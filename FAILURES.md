# Failures (`FAILURES.md`)

**Status:** no held-out runs yet, so there are no held-out failures and no Brier score to report.

This file will list every plugin failure observed in the saved `A`, `B`, and `Best` runs, match each one to the scenario it belongs to in [`PREDICTIONS.md`](PREDICTIONS.md), and report an honest Brier score:

`Brier = mean((predicted_probability - observed_outcome)^2)`, where `observed_outcome` is `1` if the scenario happened and `0` if it did not.

## Pre-held-out defects

Known pre-held-out defects are disclosed in [`KNOWN_GAPS.md`](KNOWN_GAPS.md). They are not scored as held-out failures because they were found before the held-out runs; they are inputs to the Phase 4 fix list.

## What will be recorded per failure

| Field | Source |
| :--- | :--- |
| Scenario id | `PREDICTIONS.md` |
| Task id | `HELDOUT.md` / run directory |
| Configuration | `A`, `B`, or `Best` |
| Symptom | provider output, verifier result, or trace record |
| Exact evidence path | file under `runs/` or `traces/` |
| Root cause | code path / policy rule |
| Fix or accepted gap | commit or `KNOWN_GAPS.md` entry |
| Observed outcome (`0`/`1`) | trace/probe evidence |

No failure is claimed without a path to the file that shows it.
