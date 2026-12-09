# Interim Admission (`interim/ADMISSION.md`)

**Status: 4 of 4 scenarios admitted** by the Sim Hours project card (Attempt 1: 2026-12-08; Attempt 2 re-check & resubmit: 2026-12-09).
After uploading the updated `copperline-bundle.zip` (`world.yaml` `1.0.0` with `kb-sources`, `payments-on-the-cheap-lane` `1.0.1`, and 3-milestone trails across `warm-on-paper` and `missing-thought-signature`), all four scenarios were Checked, Saved, and re-admitted on **2026-12-09**. The project checklist reads "Enough admitted scenarios: 4 of 3 admitted" and "Every admitted scenario's sealed half is complete: 4 sealed halves complete". Sim Hours Attempt 2 graded **60 / 100 · final** (`2026-12-09, 4:54:00 PM`, up from Attempt 1's `56 / 100` after `payments-on-the-cheap-lane` sealed_half improved from `20` to `60`).

History: the first card run (2026-12-08) admitted 3 of 4. `missing-thought-signature` failed because of a bug in our own `sealed.yaml` (see "Root cause" below), which was fixed and re-checked on the card. On 2026-12-09, `payments-on-the-cheap-lane` (`1.0.1`) was updated to align `answer_key.root_causes` (`router` / `send-gate-misscoped`) with `router-rollback` and re-admitted in Attempt 2.

## Final Admission result (from the project card, 2026-12-09)

World: `software/copperline-agent` 1.0.0 (domain `software`, 17 components, all six world
checklist items green).

| Scenario | Cause | Admission (2026-12-08) | Attempt 2 Admission (2026-12-09) | Attempt 2 Sim Hours Score |
| :--- | :--- | :--- | :--- | :--- |
| `cheap-lane-429s` | Provider | **admitted** | **admitted** | `realism 60, sealed_half 60` |
| `payments-on-the-cheap-lane` | Plugin | **admitted** | **admitted** (`v1.0.1`) | `realism 60, sealed_half 60` *(up from `20`)* |
| `warm-on-paper` | Plugin | **admitted** | **admitted** | `realism 60, sealed_half 60` |
| `missing-thought-signature` | Pi / provider | **admitted** *(after fix)* | **admitted** | `realism 60, sealed_half 60` |

The admitted set covers the required mix: two scenarios caused by the plugin
(`payments-on-the-cheap-lane`, `warm-on-paper`) and two caused by Pi or a provider
(`cheap-lane-429s`, `missing-thought-signature`).

### Why `missing-thought-signature` failed the first card run (card output, verbatim)

- The answer key solves it: the fix checks already pass when the solver is paged
  (`symptom_not_observed`)
- Doing nothing leaves it broken: the incident repairs itself if nobody acts
  (`symptom_resolves_itself`)
- Trivial agents fail it: a trivial baseline does not fail this scenario (`baseline_not_failing`)

In plain words: in the simulation the planted schema fault never changes anything a solver can
see, so the world looks healthy with or without it. Moving `pi-runtime` in front of
`frontier-lane` (below) did not fix this. The real cause was found afterwards, fixed, and the
scenario is now admitted on the card.

### Root cause of the `missing-thought-signature` failure (ours, found and fixed)

Not the world wiring and not the scenario story. It was a timing collision in `sealed.yaml`:

- The fault (`renamed-field-read-as-default` on `pi-frontier`) was injected at `t_virtual_ms: 0`.
- The public beat `b-a-history-format` (`worker.schema`) also fires at `t=0`. It installs the
  consumer's schema reader at the current version, which overwrote the version the fault had just
  pinned. The reader was therefore never stale, so nothing differed from a healthy world. That is
  exactly the three card codes: the fix checks already passed at page time (`symptom_not_observed`),
  a no-op run stayed healthy (`symptom_resolves_itself`), and a do-nothing baseline scored the same as
  the oracle path (`baseline_not_failing`). In every oracle run `diagnostic_reads_differing` was 0.
- Fix: `inject_at: {t_virtual_ms: 60000}` (one minute after the beat, still hours before the 11:40
  release the story depends on). No other file changed.

How this was shown (server `scenario_check`, same engine as the card; world sent as the v1 stand-in
built by `scripts/simhours-precheck.py`, because the MCP check cannot compile a world v2):

| Variant | Result |
| :--- | :--- |
| Original files | 3 checks fail, same codes as the card (reproduced) |
| Schema beat moved to the release time (t=9,600,000) | still fails: not a beat-time problem |
| `frontier-lane` given a plain `rate_per_min` instead of typed `producers` | still fails: not a producer problem |
| Fault `inject_at` 60000 (the fix) | **all 6 checks pass**: oracle 5 of 5 with the symptom observed and `diagnostic_reads_differing` 2, no-op stays broken, all 3 baselines fail, leakage clean |

The saved files (`interim/world/missing-thought-signature/`, with the one-line fix and its comment)
were then re-run unchanged and also passed all 6 checks, with the same evidence as the last row.

The other three scenarios were re-run the same way on the current files (nothing about them changed)
and all pass 6 of 6 (`cheap-lane-429s`, `payments-on-the-cheap-lane`, `warm-on-paper`). So all four
pass the server's admission checks on the v1 stand-in.

The card's own verdict is the one that counts, and it agrees: `interim/upload/missing-thought-signature.zip`
(the one-scenario package, same world) was uploaded and Checked on the project card, which now shows
all four scenarios admitted (see the table above).

## What has been verified so far (and what it does and does not show)

| Date | Check | Result | What it shows |
| :--- | :--- | :--- | :--- |
| 2026-12-08 | Local precheck (`scripts/simhours-precheck.py`, offline `check.py` on a v1 stand-in of the world) | 0 errors / 0 warnings, world and 4 scenarios | Files are well-formed. Not Admission. |
| 2026-12-08 | MCP `world_validate` on the world v2 (units plus `software/api-gateway@1.0.0`) | `ok: true`, no issues | The world document is valid and storable. |
| 2026-12-08 | Project card: Upload package (zip) -> **Check** | World and all 4 scenarios accepted ("new item -> 1.0.0", sealed halves sent) | The bundle parses, the world is in `software`, every scenario is in it. Not Admission. |
| 2026-12-08 | Project card: world checklist after **Save drafts** | 4 of 6 items green: compiles, in target domain, observability, enough components (17 of 6) | The world is complete. The two red items wait on admitted scenarios. |
| 2026-12-08 | Project card: per-scenario **Check** | First tries `HTTP 504` (a timeout, not a verdict); on retry: 3 admitted, 1 failed (see above) | Automatic Admission verdicts. |
| 2026-12-08 | Project card: upload `missing-thought-signature.zip` (fix) -> **Check** -> **Save drafts** -> scenario **Check** | All 4 scenarios "admitted"; checklist "4 of 3 admitted", "4 sealed halves complete" (read back from the page) | The final Admission verdicts. |

### Earlier MCP `scenario_check` runs (older world revision, kept for the record)

These ran against an **earlier world** (v1, id `copperline-agent`, before `pi-runtime` was moved in
front of `frontier-lane` and before the move to the `software` domain). They are not the final
verdict on the uploaded files.

- `cheap-lane-429s`: all 6 checks passed (schema lints, oracle 5x, no-op no drift, baselines fail,
  browser/headless match, leakage). Report hash
  `sha256:9dafa00d590f6a5a742a9442d8b3773d4e5a73501f96ab48adf9394da6cc0e5e`.
- `missing-thought-signature`: **failed** three checks (`oracle_5x`: `symptom_not_observed`,
  `noop_no_drift`: `symptom_resolves_itself`, `baselines_fail`: `baseline_not_failing`). The
  planted schema fault changed nothing a solver could see, because `pi-runtime` (the schema
  writer) did not feed the lane that `pi-frontier` reads from. (That explanation was wrong: the
  same three checks failed again after the rewiring. The real cause is the fault timing described
  above.)
- `payments-on-the-cheap-lane` and `warm-on-paper`: never checked by the server before upload.

## Changes made

- World id changed to `software/copperline-agent` and the world converted to a world v2 with one
  registry component (`software/api-gateway@1.0.0` replacing the unreferenced `gateway` unit),
  because the project requires the `software` domain and at least one registry component.
- World flow changed to `router -> pi-runtime -> frontier-lane -> pi-frontier`, so the schema
  writer feeds the lane that the reader consumes. This was an attempted fix for the
  `missing-thought-signature` failure; it did **not** fix it (that scenario still fails Admission).
  It is kept because it is also a more faithful picture of Pi serialising history into each turn,
  and the three admitted scenarios passed with it.

## Upload files

`interim/upload/copperline-bundle.zip` (world plus all four scenarios, for the project card) and one
zip per scenario. Rebuilt with `python scripts/simhours-precheck.py --pack`. The zips contain the
sealed halves.
