#!/usr/bin/env python3
"""Aggregate saved Harbor trial results and traces into a RESULTS.md table.

This script only reports what exists under ``runs/``. It does not invent
numbers. Until the held-out task list and the A/B/Best run directories exist,
it writes a clear "no held-out runs found" notice and exits successfully.

Usage:
    python scripts/aggregate-results.py
    python scripts/aggregate-results.py --runs-root runs --heldout HELDOUT.md --out RESULTS.generated.md
    python scripts/aggregate-results.py --runs-root runs/phase2 \
        --configs routed-smoke-phase2 --out /tmp/phase2.md
"""

from __future__ import annotations

import argparse
import json
import statistics
from datetime import datetime
from pathlib import Path
from typing import Any


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs-root", default="runs", help="Directory containing per-config run folders (default: runs)")
    parser.add_argument(
        "--configs",
        default="A,B,Best",
        help="Comma-separated configuration directory names (default: A,B,Best)",
    )
    parser.add_argument("--policy", default="policy/copperline-policy.json", help="Policy JSON for per-token cost split")
    parser.add_argument("--heldout", default="", help="Optional HELDOUT.md path to validate 100% task coverage")
    parser.add_argument("--out", default="RESULTS.generated.md", help="Markdown output path")
    parser.add_argument("--json-out", default="", help="Optional JSON summary output path")
    parser.add_argument("--sync-traces", default="", help="Optional directory (e.g. traces) to copy Best JSONL trace files into")
    return parser.parse_args()


def load_policy_models(path: Path) -> dict[str, dict[str, Any]]:
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data.get("models", {}) if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def load_heldout_ids(path: Path) -> list[str]:
    if not path.is_file():
        return []
    ids: list[str] = []
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or line.startswith(">"):
            continue
        if " " in line or "\t" in line:
            continue
        ids.append(line)
    return ids


def load_trial_result(path: Path) -> dict[str, Any] | None:
    """Return a trial-level result object, or None for a job-level summary."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if not isinstance(data, dict):
        return None
    if "agent_result" not in data and "verifier_result" not in data:
        return None
    return data


def to_float(value: Any, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def to_int(value: Any, default: int = 0) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def parse_dt(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    text = value.replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(text)
    except ValueError:
        return None


def wall_seconds(data: dict[str, Any]) -> float | None:
    start = parse_dt(data.get("started_at"))
    end = parse_dt(data.get("finished_at"))
    if start is None or end is None:
        return None
    try:
        return max(0.0, (end - start).total_seconds())
    except TypeError:
        return max(0.0, (end.replace(tzinfo=None) - start.replace(tzinfo=None)).total_seconds())


def task_name(data: dict[str, Any], path: Path) -> str:
    name = data.get("task_name")
    if isinstance(name, str) and name:
        return name
    task_id = data.get("task_id")
    if isinstance(task_id, dict) and isinstance(task_id.get("path"), str) and task_id["path"]:
        return Path(task_id["path"]).name
    trial = data.get("trial_name")
    if isinstance(trial, str) and trial:
        return trial.rsplit("__", 1)[0]
    return path.parent.name


def reward_value(data: dict[str, Any]) -> float | None:
    verifier = data.get("verifier_result")
    if isinstance(verifier, dict):
        rewards = verifier.get("rewards")
        if isinstance(rewards, dict) and rewards:
            if "reward" in rewards:
                return to_float(rewards["reward"], 0.0)
            for value in rewards.values():
                if isinstance(value, (int, float)):
                    return float(value)
        if "reward" in verifier:
            return to_float(verifier["reward"], 0.0)
    if "reward" in data:
        return to_float(data["reward"], 0.0)
    return None


def parse_pi_latencies_and_split(trial_dir: Path, models_cfg: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Extract per-LLM-call latencies and token/USD splits from agent/pi.txt and agent/traces/*.jsonl."""
    latencies: list[float] = []
    cached_usd = 0.0
    uncached_usd = 0.0
    output_usd = 0.0
    uncached_tokens = 0
    cached_tokens = 0
    output_tokens = 0
    saw_pi_usage = False

    pi_txt = trial_dir / "agent" / "pi.txt"
    if pi_txt.is_file():
        for line in pi_txt.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if not line.startswith("{"):
                continue
            try:
                ev = json.loads(line)
            except json.JSONDecodeError:
                continue
            if ev.get("type") != "message_end":
                continue
            msg = ev.get("message")
            if not isinstance(msg, dict) or msg.get("role") != "assistant":
                continue
            dur = msg.get("durationMs")
            if isinstance(dur, (int, float)) and dur >= 0:
                latencies.append(float(dur))
            usage = msg.get("usage")
            if isinstance(usage, dict):
                saw_pi_usage = True
                u_in = to_int(usage.get("input"), 0)
                u_cr = to_int(usage.get("cacheRead"), 0)
                u_cw = to_int(usage.get("cacheWrite"), 0)
                u_out = to_int(usage.get("output"), 0)
                uncached_tokens += u_in
                cached_tokens += u_cr
                output_tokens += u_out
                cost = usage.get("cost") if isinstance(usage.get("cost"), dict) else {}
                if any(k in cost for k in ("input", "cacheRead", "output")):
                    uncached_usd += to_float(cost.get("input"), 0.0)
                    cached_usd += to_float(cost.get("cacheRead"), 0.0) + to_float(cost.get("cacheWrite"), 0.0)
                    output_usd += to_float(cost.get("output"), 0.0)
                else:
                    model_key = f"{msg.get('provider', '')}/{msg.get('model', '')}".strip("/")
                    prices = (models_cfg.get(model_key) or {}).get("pricesPer1M") or {}
                    uncached_usd += u_in * to_float(prices.get("input"), 0.0) / 1_000_000
                    cached_usd += (u_cr + u_cw) * to_float(prices.get("cacheRead"), 0.0) / 1_000_000
                    output_usd += u_out * to_float(prices.get("output"), 0.0) / 1_000_000

    switches: int | None = None
    trace_dir = trial_dir / "agent" / "traces"
    if trace_dir.is_dir():
        trace_files = sorted(trace_dir.glob("*.jsonl"))
        if trace_files:
            switches = 0
            trace_latencies: list[float] = []
            for tf in trace_files:
                for line in tf.read_text(encoding="utf-8", errors="replace").splitlines():
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        rec = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    if rec.get("economics", {}).get("switched") is True:
                        switches += 1
                    actual = rec.get("actualUsage")
                    if isinstance(actual, dict) and isinstance(actual.get("latencyMs"), (int, float)):
                        trace_latencies.append(float(actual["latencyMs"]))
            if not latencies and trace_latencies:
                latencies = trace_latencies

    if switches is None:
        receipt_path = trial_dir / "agent" / "receipt.json"
        if receipt_path.is_file():
            try:
                receipt = json.loads(receipt_path.read_text(encoding="utf-8"))
                if isinstance(receipt.get("switches"), int):
                    switches = receipt["switches"]
            except (OSError, json.JSONDecodeError):
                pass

    return {
        "call_latencies_ms": latencies,
        "saw_pi_usage": saw_pi_usage,
        "uncached_tokens": uncached_tokens,
        "cached_tokens": cached_tokens,
        "output_tokens": output_tokens,
        "cached_usd": cached_usd,
        "uncached_usd": uncached_usd,
        "output_usd": output_usd,
        "switches": switches,
    }


def fallback_cost_split(agent: dict[str, Any], models_cfg: dict[str, dict[str, Any]]) -> tuple[float, float, float]:
    """Fallback USD split from result.json model_usage + policy pricing when pi.txt is absent."""
    model_usage = agent.get("model_usage")
    if not isinstance(model_usage, dict):
        return (0.0, 0.0, 0.0)
    cached_usd = 0.0
    uncached_usd = 0.0
    output_usd = 0.0
    for model_key, stats in model_usage.items():
        if not isinstance(stats, dict):
            continue
        prices = (models_cfg.get(model_key) or {}).get("pricesPer1M") or {}
        uncached_usd += to_int(stats.get("n_input_tokens"), 0) * to_float(prices.get("input"), 0.0) / 1_000_000
        cached_usd += to_int(stats.get("n_cache_tokens"), 0) * to_float(prices.get("cacheRead"), 0.0) / 1_000_000
        output_usd += to_int(stats.get("n_output_tokens"), 0) * to_float(prices.get("output"), 0.0) / 1_000_000
    return (cached_usd, uncached_usd, output_usd)


def collect_config(config_dir: Path, models_cfg: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    """Collect one row per task, keeping the latest trial result per task."""
    rows: dict[str, dict[str, Any]] = {}
    for path in sorted(config_dir.rglob("result.json")):
        data = load_trial_result(path)
        if data is None:
            continue
        name = task_name(data, path)
        reward = reward_value(data)
        if reward is None:
            continue
        agent = data.get("agent_result") if isinstance(data.get("agent_result"), dict) else {}
        finished = str(data.get("finished_at") or data.get("updated_at") or "")
        extra = parse_pi_latencies_and_split(path.parent, models_cfg)
        if extra["saw_pi_usage"]:
            cached_usd = extra["cached_usd"]
            uncached_usd = extra["uncached_usd"]
            output_usd = extra["output_usd"]
            uncached_tok = extra["uncached_tokens"]
            cached_tok = extra["cached_tokens"]
            output_tok = extra["output_tokens"]
        else:
            cached_usd, uncached_usd, output_usd = fallback_cost_split(agent, models_cfg)
            cached_tok = to_int(agent.get("n_cache_tokens"), 0)
            # Harbor's Pi adapter reports n_input_tokens as total input (uncached + cached).
            uncached_tok = max(0, to_int(agent.get("n_input_tokens"), 0) - cached_tok)
            output_tok = to_int(agent.get("n_output_tokens"), 0)

        row = {
            "task": name,
            "passed": reward >= 1.0,
            "reward": reward,
            "cost_usd": to_float(agent.get("cost_usd"), 0.0),
            "cached_usd": cached_usd,
            "uncached_usd": uncached_usd,
            "output_usd": output_usd,
            "input_tokens": uncached_tok,
            "cache_tokens": cached_tok,
            "output_tokens": output_tok,
            "wall_seconds": wall_seconds(data),
            "call_latencies_ms": extra["call_latencies_ms"],
            "switches": extra["switches"],
            "models": agent.get("model_usage") if isinstance(agent.get("model_usage"), dict) else {},
            "finished_at": finished,
            "result_path": str(path),
        }
        existing = rows.get(name)
        if existing is None or row["finished_at"] >= existing["finished_at"]:
            rows[name] = row
    return sorted(rows.values(), key=lambda r: r["task"])


def summarize(config: str, rows: list[dict[str, Any]]) -> dict[str, Any]:
    total = len(rows)
    passed = sum(1 for r in rows if r["passed"])
    total_cost = sum(r["cost_usd"] for r in rows)
    cached_usd = sum(r["cached_usd"] for r in rows)
    uncached_usd = sum(r["uncached_usd"] for r in rows)
    output_usd = sum(r["output_usd"] for r in rows)
    input_tokens = sum(r["input_tokens"] for r in rows)
    cache_tokens = sum(r["cache_tokens"] for r in rows)
    output_tokens = sum(r["output_tokens"] for r in rows)
    walls = [r["wall_seconds"] for r in rows if r["wall_seconds"] is not None]
    all_latencies = [ms for r in rows for ms in r["call_latencies_ms"]]
    switch_counts = [r["switches"] for r in rows if r["switches"] is not None]
    switches_total: int | None = (
        sum(switch_counts) if switch_counts else (0 if config in ("A", "B") and rows else None)
    )
    cache_denominator = input_tokens + cache_tokens
    return {
        "tasks": total,
        "passed": passed,
        "pass_rate": (passed / total) if total else None,
        "total_cost_usd": total_cost,
        "cost_per_passed_task_usd": (total_cost / passed) if passed else None,
        "cached_usd_per_passed_task": (cached_usd / passed) if passed else None,
        "uncached_usd_per_passed_task": (uncached_usd / passed) if passed else None,
        "output_usd_per_passed_task": (output_usd / passed) if passed else None,
        "cached_usd": cached_usd,
        "uncached_usd": uncached_usd,
        "output_usd": output_usd,
        "input_tokens": input_tokens,
        "cache_tokens": cache_tokens,
        "output_tokens": output_tokens,
        "cache_hit_rate": (cache_tokens / cache_denominator) if cache_denominator else None,
        "median_call_latency_ms": statistics.median(all_latencies) if all_latencies else None,
        "median_wall_seconds": statistics.median(walls) if walls else None,
        "switches": switches_total,
        "models": sorted({model for r in rows for model in r["models"].keys()}),
    }


def fmt_usd(value: float | None) -> str:
    return "n/a" if value is None else f"${value:.5f}"


def fmt_pct(value: float | None) -> str:
    return "n/a" if value is None else f"{value * 100:.1f}%"


def fmt_seconds(value: float | None) -> str:
    return "n/a" if value is None else f"{value:.1f} s"


def fmt_ms(value: float | None) -> str:
    return "n/a" if value is None else f"{value:.0f} ms"


def build_markdown(
    root: Path,
    configs: list[str],
    results: dict[str, dict[str, Any]],
    heldout_ids: list[str],
) -> str:
    lines: list[str] = []
    lines.append("# Generated results summary")
    lines.append("")
    lines.append(f"Source: `{root}`. This file is generated by `scripts/aggregate-results.py`; do not edit by hand.")
    lines.append("")
    if not any(result["rows"] for result in results.values()):
        lines.append("**No held-out runs found.** The A/B/Best run directories are empty or absent. No performance number is claimed.")
        lines.append("")
        lines.append("Expected layout: `runs/A/.../result.json`, `runs/B/.../result.json`, `runs/Best/.../result.json`.")
        return "\n".join(lines) + "\n"

    if heldout_ids:
        lines.append(f"Held-out coverage check (`HELDOUT.md` = {len(heldout_ids)} task(s)):")
        heldout_set = {item.split("/")[-1] for item in heldout_ids}
        for config in configs:
            seen = {r["task"].split("/")[-1] for r in results[config]["rows"]}
            missing = sorted(heldout_set - seen)
            extra = sorted(seen - heldout_set)
            status = "complete" if not missing and not extra else f"missing={len(missing)}, extra={len(extra)}"
            lines.append(f"- **{config}:** {len(seen & heldout_set)}/{len(heldout_set)} ({status})")
        lines.append("")

    lines.append(
        "| Configuration | Tasks passed / total | Cost per passed task (cached / uncached / output USD) | Cache hit rate | Median call latency | Median wall-clock | Switches |"
    )
    lines.append("| :--- | :---: | ---: | ---: | ---: | ---: | ---: |")
    for config in configs:
        summary = results[config]["summary"]
        rows = results[config]["rows"]
        if not rows:
            lines.append(f"| **{config}** | no runs | n/a | n/a | n/a | n/a | n/a |")
            continue
        cpt = fmt_usd(summary["cost_per_passed_task_usd"])
        split = (
            f"{cpt} ({fmt_usd(summary['cached_usd_per_passed_task'])} / "
            f"{fmt_usd(summary['uncached_usd_per_passed_task'])} / "
            f"{fmt_usd(summary['output_usd_per_passed_task'])})"
        )
        lines.append(
            "| **{config}** | {passed}/{total} | {split} | {hit} | {lat} | {wall} | {sw} |".format(
                config=config,
                passed=summary["passed"],
                total=summary["tasks"],
                split=split,
                hit=fmt_pct(summary["cache_hit_rate"]),
                lat=fmt_ms(summary["median_call_latency_ms"]),
                wall=fmt_seconds(summary["median_wall_seconds"]),
                sw=str(summary["switches"]) if summary["switches"] is not None else "n/a",
            )
        )
    lines.append("")

    if "A" in results and "Best" in results and results["A"]["rows"] and results["Best"]["rows"]:
        a_sum = results["A"]["summary"]
        b_sum = results["Best"]["summary"]
        worse_items: list[str] = []
        if b_sum["passed"] < a_sum["passed"]:
            worse_items.append(f"Pass count: Best passed {b_sum['passed']}/{b_sum['tasks']} vs. A {a_sum['passed']}/{a_sum['tasks']}.")
        if (
            b_sum["cost_per_passed_task_usd"] is not None
            and a_sum["cost_per_passed_task_usd"] is not None
            and b_sum["cost_per_passed_task_usd"] > a_sum["cost_per_passed_task_usd"]
        ):
            worse_items.append(
                f"Cost per passed task: Best {fmt_usd(b_sum['cost_per_passed_task_usd'])} vs. A {fmt_usd(a_sum['cost_per_passed_task_usd'])}."
            )
        if (
            b_sum["cache_hit_rate"] is not None
            and a_sum["cache_hit_rate"] is not None
            and b_sum["cache_hit_rate"] < a_sum["cache_hit_rate"]
        ):
            worse_items.append(
                f"Cache hit rate: Best {fmt_pct(b_sum['cache_hit_rate'])} vs. A {fmt_pct(a_sum['cache_hit_rate'])}."
            )
        if (
            b_sum["median_call_latency_ms"] is not None
            and a_sum["median_call_latency_ms"] is not None
            and b_sum["median_call_latency_ms"] > a_sum["median_call_latency_ms"]
        ):
            worse_items.append(
                f"Median LLM call latency: Best {fmt_ms(b_sum['median_call_latency_ms'])} vs. A {fmt_ms(a_sum['median_call_latency_ms'])}."
            )
        if (
            b_sum["median_wall_seconds"] is not None
            and a_sum["median_wall_seconds"] is not None
            and b_sum["median_wall_seconds"] > a_sum["median_wall_seconds"]
        ):
            worse_items.append(
                f"Median wall-clock time: Best {fmt_seconds(b_sum['median_wall_seconds'])} vs. A {fmt_seconds(a_sum['median_wall_seconds'])}."
            )

        a_by_task = {r["task"]: r for r in results["A"]["rows"]}
        regressions = [
            r["task"]
            for r in results["Best"]["rows"]
            if not r["passed"] and a_by_task.get(r["task"], {}).get("passed")
        ]
        if regressions:
            worse_items.append(f"Tasks passed by A but failed by Best: {', '.join(regressions)}.")

        lines.append("## Where Best performed worse than A")
        lines.append("")
        if worse_items:
            for item in worse_items:
                lines.append(f"- {item}")
        else:
            lines.append("- Best did not score worse than A on any tracked aggregate metric or task pass outcome.")
        lines.append("")

    lines.append("## Per-task rows")
    lines.append("")
    for config in configs:
        rows = results[config]["rows"]
        if not rows:
            continue
        lines.append(f"### {config}")
        lines.append("")
        lines.append("| Task | Passed | Reward | Cost | Cached USD | Uncached USD | Output USD | Input tok | Cache tok | Output tok | Median call ms | Wall | Switches | Result file |")
        lines.append("| :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |")
        for row in rows:
            med_lat = statistics.median(row["call_latencies_ms"]) if row["call_latencies_ms"] else None
            lines.append(
                "| {task} | {passed} | {reward:.3f} | {cost} | {cu} | {uu} | {ou} | {inp} | {cache} | {out} | {lat} | {wall} | {sw} | `{path}` |".format(
                    task=row["task"],
                    passed="yes" if row["passed"] else "no",
                    reward=row["reward"],
                    cost=fmt_usd(row["cost_usd"]),
                    cu=fmt_usd(row["cached_usd"]),
                    uu=fmt_usd(row["uncached_usd"]),
                    ou=fmt_usd(row["output_usd"]),
                    inp=row["input_tokens"],
                    cache=row["cache_tokens"],
                    out=row["output_tokens"],
                    lat=fmt_ms(med_lat),
                    wall=fmt_seconds(row["wall_seconds"]),
                    sw=str(row["switches"]) if row["switches"] is not None else "n/a",
                    path=row["result_path"],
                )
            )
        lines.append("")
    lines.append("## Notes")
    lines.append("")
    lines.append("- `Input tok` is uncached input tokens and `Cache tok` is cached input tokens (from `agent/pi.txt`, or `n_input_tokens - n_cache_tokens` because Harbor's Pi adapter sets `n_input_tokens` to total input). Cache hit rate = `cache / (uncached + cache)`.")
    lines.append("- Per-call latencies and token USD splits are parsed directly from `agent/pi.txt` (`message_end`) with `agent/traces/*.jsonl` and `result.json` fallbacks.")
    lines.append("- Total cost is the Harbor-reported `agent_result.cost_usd`.")
    return "\n".join(lines) + "\n"


def main() -> int:
    args = parse_args()
    root = Path(args.runs_root)
    configs = [c.strip() for c in args.configs.split(",") if c.strip()]
    models_cfg = load_policy_models(Path(args.policy))
    heldout_ids = load_heldout_ids(Path(args.heldout)) if args.heldout else []
    results: dict[str, dict[str, Any]] = {}
    for config in configs:
        config_dir = root / config
        rows = collect_config(config_dir, models_cfg) if config_dir.is_dir() else []
        results[config] = {"rows": rows, "summary": summarize(config, rows)}

    markdown = build_markdown(root, configs, results, heldout_ids)
    out_path = Path(args.out)
    out_path.write_text(markdown, encoding="utf-8")
    print(markdown)

    if args.sync_traces:
        import shutil
        dest_dir = Path(args.sync_traces)
        dest_dir.mkdir(parents=True, exist_ok=True)
        for row in results.get("Best", {}).get("rows", []):
            trial_dir = Path(row["result_path"]).parent
            t_dir = trial_dir / "agent" / "traces"
            if t_dir.is_dir():
                for tf in sorted(t_dir.glob("*.jsonl")):
                    shutil.copy2(tf, dest_dir / tf.name)

    if args.json_out:
        summary = {
            "source": str(root),
            "configs": {
                config: {
                    "summary": results[config]["summary"],
                    "tasks": results[config]["rows"],
                }
                for config in configs
            },
        }
        Path(args.json_out).write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
