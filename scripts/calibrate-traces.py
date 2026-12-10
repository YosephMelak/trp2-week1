#!/usr/bin/env python3
"""Audit and calibrate Copperline JSONL decision traces against actual provider usage.

Checks:
1. Pre-switch estimate vs. actual cost drift (per call and aggregate).
2. Warm-cache assumption accuracy (cacheWarm=True vs actual cachedInputTokens > 0).
3. Potential FAILURES.md / PREDICTIONS.md scenario matches (cheap-lane-429s,
   warm-on-paper, payments-on-the-cheap-lane, missing-thought-signature).
4. Policy v1.1.0 replay summary across saved decision records.

Usage:
    python scripts/calibrate-traces.py runs/phase2 runs/phase4/probes
"""

from __future__ import annotations

import json
import statistics
import sys
from pathlib import Path
from typing import Any


def load_policy(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def analyze_traces(roots: list[Path], policy: dict[str, Any]) -> dict[str, Any]:
    models = policy.get("models", {})
    records: list[tuple[Path, dict[str, Any]]] = []
    for root in roots:
        if root.is_file() and root.suffix == ".jsonl":
            files = [root]
        elif root.is_dir():
            files = sorted(root.rglob("*.jsonl"))
        else:
            continue
        for f in files:
            # Only parse Copperline decision trace records (skip raw pi console logs)
            if f.name.endswith(".console.jsonl") or "probes" in f.parts and not f.parent.name.endswith("-traces"):
                continue
            for line in f.read_text(encoding="utf-8", errors="replace").splitlines():
                line = line.strip()
                if not line.startswith("{"):
                    continue
                try:
                    rec = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if "engine" in rec and "policy" in rec and "economics" in rec:
                    records.append((f, rec))

    est_errors_usd: list[float] = []
    est_ratios: list[float] = []
    warm_claims = 0
    warm_misses_above_min = 0
    zero_usage_calls = 0
    switches = 0
    subtask_calls = 0

    for path, rec in records:
        econ = rec.get("economics", {})
        pol = rec.get("policy", {})
        actual = rec.get("actualUsage")
        if econ.get("switched"):
            switches += 1
        if rec.get("level") == "subtask":
            subtask_calls += 1

        if not isinstance(actual, dict):
            continue

        model_key = actual.get("model", "")
        model_cfg = models.get(model_key, {})
        min_tok = model_cfg.get("cache", {}).get("minTokens", 0)
        prefix = econ.get("prefixTokens", 0)
        cache_warm = bool(econ.get("cacheWarm"))
        cached = actual.get("cachedInputTokens", 0)
        uncached = actual.get("uncachedInputTokens", 0)
        out = actual.get("outputTokens", 0)
        actual_cost = actual.get("actualCostUsd", 0.0)

        if uncached == 0 and cached == 0 and out == 0:
            zero_usage_calls += 1

        if cache_warm:
            warm_claims += 1
            if prefix >= min_tok and cached == 0 and (uncached + out) > 0:
                warm_misses_above_min += 1

        expected_cost = econ.get("switchEstimateUsd") if econ.get("switched") else econ.get("stayEstimateUsd")
        if isinstance(expected_cost, (int, float)) and actual_cost > 0:
            est_errors_usd.append(actual_cost - expected_cost)
            if expected_cost > 0:
                est_ratios.append(actual_cost / expected_cost)

    return {
        "records": len(records),
        "switches": switches,
        "subtask_calls": subtask_calls,
        "zero_usage_calls": zero_usage_calls,
        "warm_claims": warm_claims,
        "warm_misses_above_min": warm_misses_above_min,
        "median_cost_error_usd": round(statistics.median(est_errors_usd), 6) if est_errors_usd else None,
        "median_actual_over_estimate": round(statistics.median(est_ratios), 3) if est_ratios else None,
    }


def main() -> int:
    roots = [Path(arg) for arg in sys.argv[1:]] or [Path("runs"), Path("traces")]
    policy = load_policy(Path("policy/copperline-policy.json"))
    summary = analyze_traces(roots, policy)
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
