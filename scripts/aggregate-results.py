#!/usr/bin/env python3
"""Aggregate saved Harbor trial results into a RESULTS.md table.

This script only reports what exists under ``runs/``. It does not invent
numbers. Until the held-out task list and the A/B/Best run directories exist,
it writes a clear "no held-out runs found" notice and exits successfully.

Usage:
    python scripts/aggregate-results.py
    python scripts/aggregate-results.py --runs-root runs --out RESULTS.generated.md
    python scripts/aggregate-results.py --runs-root runs/phase0 \
        --configs smoke-check__phase0-final --out /tmp/phase0-smoke.md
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
    parser.add_argument("--out", default="RESULTS.generated.md", help="Markdown output path")
    parser.add_argument("--json-out", default="", help="Optional JSON summary output path")
    return parser.parse_args()


def load_trial_result(path: Path) -> dict[str, Any] | None:
    """Return a trial-level result object, or None for a job-level summary."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if not isinstance(data, dict):
        return None
    # Job-level result.json has "stats" but no agent_result. Trial-level has agent_result.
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
        # One timestamp is naive and the other is aware; compare naive values.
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
            # Prefer "reward"; otherwise use the first numeric reward.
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


def collect_config(config_dir: Path) -> list[dict[str, Any]]:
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
        row = {
            "task": name,
            "passed": reward >= 1.0,
            "reward": reward,
            "cost_usd": to_float(agent.get("cost_usd"), 0.0),
            "input_tokens": to_int(agent.get("n_input_tokens"), 0),
            "cache_tokens": to_int(agent.get("n_cache_tokens"), 0),
            "output_tokens": to_int(agent.get("n_output_tokens"), 0),
            "wall_seconds": wall_seconds(data),
            "models": agent.get("model_usage") if isinstance(agent.get("model_usage"), dict) else {},
            "finished_at": finished,
            "result_path": str(path),
        }
        existing = rows.get(name)
        if existing is None or row["finished_at"] >= existing["finished_at"]:
            rows[name] = row
    return sorted(rows.values(), key=lambda r: r["task"])


def summarize(rows: list[dict[str, Any]]) -> dict[str, Any]:
    total = len(rows)
    passed = sum(1 for r in rows if r["passed"])
    total_cost = sum(r["cost_usd"] for r in rows)
    input_tokens = sum(r["input_tokens"] for r in rows)
    cache_tokens = sum(r["cache_tokens"] for r in rows)
    output_tokens = sum(r["output_tokens"] for r in rows)
    walls = [r["wall_seconds"] for r in rows if r["wall_seconds"] is not None]
    cache_denominator = input_tokens + cache_tokens
    return {
        "tasks": total,
        "passed": passed,
        "pass_rate": (passed / total) if total else None,
        "total_cost_usd": total_cost,
        "cost_per_passed_task_usd": (total_cost / passed) if passed else None,
        "input_tokens": input_tokens,
        "cache_tokens": cache_tokens,
        "output_tokens": output_tokens,
        "cache_hit_rate": (cache_tokens / cache_denominator) if cache_denominator else None,
        "median_wall_seconds": statistics.median(walls) if walls else None,
        "models": sorted({model for r in rows for model in r["models"].keys()}),
    }


def fmt_usd(value: float | None) -> str:
    return "n/a" if value is None else f"${value:.6f}"


def fmt_pct(value: float | None) -> str:
    return "n/a" if value is None else f"{value * 100:.1f}%"


def fmt_seconds(value: float | None) -> str:
    return "n/a" if value is None else f"{value:.1f} s"


def build_markdown(root: Path, configs: list[str], results: dict[str, dict[str, Any]]) -> str:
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

    lines.append("| Configuration | Tasks passed / total | Cost per passed task | Cached input | Uncached input | Output | Cache hit rate | Median wall-clock | Switches |")
    lines.append("| :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
    for config in configs:
        summary = results[config]["summary"]
        rows = results[config]["rows"]
        if not rows:
            lines.append(f"| **{config}** | no runs | n/a | n/a | n/a | n/a | n/a | n/a | n/a |")
            continue
        lines.append(
            "| **{config}** | {passed}/{total} | {cpt} | {cached} | {uncached} | {output} | {hit} | {wall} | n/a (traces) |".format(
                config=config,
                passed=summary["passed"],
                total=summary["tasks"],
                cpt=fmt_usd(summary["cost_per_passed_task_usd"]),
                cached=summary["cache_tokens"],
                uncached=summary["input_tokens"],
                output=summary["output_tokens"],
                hit=fmt_pct(summary["cache_hit_rate"]),
                wall=fmt_seconds(summary["median_wall_seconds"]),
            )
        )
    lines.append("")
    lines.append("## Per-task rows")
    lines.append("")
    for config in configs:
        rows = results[config]["rows"]
        if not rows:
            continue
        lines.append(f"### {config}")
        lines.append("")
        lines.append("| Task | Passed | Reward | Cost | Input | Cache | Output | Wall | Result file |")
        lines.append("| :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |")
        for row in rows:
            lines.append(
                "| {task} | {passed} | {reward:.3f} | {cost} | {inp} | {cache} | {out} | {wall} | `{path}` |".format(
                    task=row["task"],
                    passed="yes" if row["passed"] else "no",
                    reward=row["reward"],
                    cost=fmt_usd(row["cost_usd"]),
                    inp=row["input_tokens"],
                    cache=row["cache_tokens"],
                    out=row["output_tokens"],
                    wall=fmt_seconds(row["wall_seconds"]),
                    path=row["result_path"],
                )
            )
        lines.append("")
    lines.append("## Notes")
    lines.append("")
    lines.append("- `n_input_tokens` is treated as uncached input; `n_cache_tokens` is treated as cached input. Cache hit rate = cache / (uncached + cache).")
    lines.append("- Median latency per LLM call and the switch count require the JSONL decision records in `traces/`; this script reports `n/a` rather than guessing.")
    lines.append("- Cost is the Harbor-reported `agent_result.cost_usd`, not a recomputed estimate.")
    return "\n".join(lines) + "\n"


def main() -> int:
    args = parse_args()
    root = Path(args.runs_root)
    configs = [c.strip() for c in args.configs.split(",") if c.strip()]
    results: dict[str, dict[str, Any]] = {}
    for config in configs:
        config_dir = root / config
        rows = collect_config(config_dir) if config_dir.is_dir() else []
        results[config] = {"rows": rows, "summary": summarize(rows)}

    markdown = build_markdown(root, configs, results)
    out_path = Path(args.out)
    out_path.write_text(markdown, encoding="utf-8")
    print(markdown)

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
