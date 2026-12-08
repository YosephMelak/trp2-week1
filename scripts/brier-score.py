#!/usr/bin/env python3
"""Score PREDICTIONS.md against observed scenario outcomes.

The predictions are the probabilities in the table in ``PREDICTIONS.md``. The
outcomes are supplied explicitly, because a scenario only counts as observed
when a saved trace or run file shows it. This script will not infer outcomes.

Usage:
    python scripts/brier-score.py
    python scripts/brier-score.py --outcome warm-on-paper=0 --outcome cheap-lane-429s=1
    python scripts/brier-score.py --outcomes outcomes.json --out FAILURES.generated.md

``outcomes.json`` is a JSON object mapping scenario id to 0 or 1.
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path


ROW_RE = re.compile(r"^\|\s*`([^`]+)`[^|]*\|[^|]*\|\s*\*\*([0-9]*\.?[0-9]+)\*\*\s*\|\s*$")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--predictions", default="PREDICTIONS.md", help="Path to PREDICTIONS.md")
    parser.add_argument("--outcome", action="append", default=[], metavar="SCENARIO=0|1", help="Observed outcome (repeatable)")
    parser.add_argument("--outcomes", default="", help="JSON file mapping scenario id to 0 or 1")
    parser.add_argument("--out", default="", help="Optional Markdown output path")
    return parser.parse_args()


def parse_predictions(path: Path) -> dict[str, float]:
    predictions: dict[str, float] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        match = ROW_RE.match(line.strip())
        if not match:
            continue
        scenario, probability = match.group(1), float(match.group(2))
        if not 0.0 <= probability <= 1.0:
            raise ValueError(f"Prediction for {scenario} is outside [0, 1]: {probability}")
        predictions[scenario] = probability
    if not predictions:
        raise ValueError(f"No prediction rows found in {path}")
    return predictions


def parse_outcomes(args: argparse.Namespace) -> dict[str, int]:
    outcomes: dict[str, int] = {}
    if args.outcomes:
        data = json.loads(Path(args.outcomes).read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            raise ValueError("--outcomes must contain a JSON object")
        for scenario, value in data.items():
            outcomes[str(scenario)] = int(value)
    for item in args.outcome:
        if "=" not in item:
            raise ValueError(f"--outcome must be SCENARIO=0|1, got: {item}")
        scenario, value = item.split("=", 1)
        outcomes[scenario.strip()] = int(value.strip())
    for scenario, value in outcomes.items():
        if value not in (0, 1):
            raise ValueError(f"Outcome for {scenario} must be 0 or 1, got: {value}")
    return outcomes


def build_markdown(predictions: dict[str, float], outcomes: dict[str, int]) -> str:
    lines = ["# Brier score", ""]
    lines.append("Brier = mean((prediction - observed)^2) over scenarios with a recorded outcome.")
    lines.append("")
    lines.append("| Scenario | Prediction | Observed | Squared error |")
    lines.append("| :--- | ---: | ---: | ---: |")
    errors: list[float] = []
    for scenario, probability in predictions.items():
        if scenario not in outcomes:
            lines.append(f"| `{scenario}` | {probability:.2f} | pending | pending |")
            continue
        observed = outcomes[scenario]
        error = (probability - observed) ** 2
        errors.append(error)
        lines.append(f"| `{scenario}` | {probability:.2f} | {observed} | {error:.4f} |")
    lines.append("")
    if errors:
        lines.append(f"**Brier score:** `{sum(errors) / len(errors):.4f}` over {len(errors)} scenario(s).")
    else:
        lines.append("**Brier score:** pending. Supply at least one observed outcome; no score is invented.")
    unknown = sorted(set(outcomes) - set(predictions))
    if unknown:
        lines.append("")
        lines.append(f"**Warning:** outcomes supplied for unknown scenarios: {', '.join(unknown)}")
    return "\n".join(lines) + "\n"


def main() -> int:
    args = parse_args()
    predictions = parse_predictions(Path(args.predictions))
    outcomes = parse_outcomes(args)
    markdown = build_markdown(predictions, outcomes)
    print(markdown)
    if args.out:
        Path(args.out).write_text(markdown, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
