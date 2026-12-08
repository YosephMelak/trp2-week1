# Interim Admission (`interim/ADMISSION.md`)

**Status:** automatic Admission results are **pending**. This file is a placeholder created during the Phase 1 repository-layout audit.

## Precheck (not Admission)

On 2026-12-08 the local Sim Hours precheck passed:

```text
.venv\Scripts\python.exe scripts\simhours-precheck.py
0 errors / 0 warnings
```

The precheck validates the local world and scenario files. It does **not** replace the Sim Hours *Import & check* automatic Admission result. The Admission result must be recorded here, scenario by scenario, before the interim submission is called complete.

## Scenarios in the world

| Scenario | Cause | Local files |
| :--- | :--- | :--- |
| `payments-on-the-cheap-lane` | Plugin | `interim/world/payments-on-the-cheap-lane/` |
| `warm-on-paper` | Plugin | `interim/world/warm-on-paper/` |
| `missing-thought-signature` | Pi / provider | `interim/world/missing-thought-signature/` |
| `cheap-lane-429s` | Provider | `interim/world/cheap-lane-429s/` |

## What must replace this file

For each scenario, record:

- the automatic Admission check result (`pass` / `fail`);
- the exact checker output or saved result file;
- any scenario edits made to pass, with the reason;
- the final submission bundle in `interim/upload/`.

Until then, the interim submission is not complete and this file must not be cited as proof of Admission.
