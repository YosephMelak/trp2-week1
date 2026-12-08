# Results (`RESULTS.md`)

**Status:** no held-out runs yet. `HELDOUT.md` is awaiting the shared task list, so there are no `A`, `B`, or `Best` results to report.

No numbers are written here until the corresponding run files and decision records exist under `runs/` and `traces/`. Figures will be generated from those files, not typed by hand.

## Required table (to be filled from run files)

| Configuration | Tasks passed / held-out total | Cost per passed task (USD) | Cached input | Uncached input | Output | Cache hit rate | Median latency per LLM call | Wall-clock per task | Switches |
| :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **A** — Pi pinned to strongest model, default effort | pending | pending | pending | pending | pending | pending | pending | pending | pending |
| **B** — Pi pinned to cheapest model | pending | pending | pending | pending | pending | pending | pending | pending | pending |
| **Best** — Pi + `RoutedPi` with the named best engine | pending | pending | pending | pending | pending | pending | pending | pending | pending |

## Generation method

`scripts/aggregate-results.py` will read the saved Harbor trial `result.json` files under `runs/A`, `runs/B`, and `runs/Best`, plus the JSONL decision records under `traces/`, and emit this table. `scripts/brier-score.py` will score the scenario predictions in `PREDICTIONS.md` against the outcomes recorded in `FAILURES.md`.

Until those files exist, this document makes no claim about savings, accuracy, latency, cache hit rate, or switch count.
