# Known gaps (`KNOWN_GAPS.md`)

This file discloses every known limitation, edge case, and untested path. It is deliberately blunt: an undisclosed gap is worse than a disclosed one.

## 1. Policy/code parity gaps from the Phase 1 audit (fixed in Phase 2)

The Phase 1 exit gate locked the policy and interfaces on paper. The Phase 2 code originally diverged in the ways below. They were fixed in the Phase 2 audit and are kept here for auditability, with the regression test that now guards each one.

| # | Was | Fix | Regression test |
| :--- | :--- | :--- | :--- |
| G1 | Windows backslash paths could bypass the sensitive-path matcher. | `checkSensitiveText()` now normalizes `\` to `/` before a case-insensitive match. | `Sensitive-path matcher normalizes Windows backslashes (G1)` |
| G2 | `P4b` non-Google fallback could select Tier 2 NVIDIA under a Tier 3 floor. | The fallback now requires `cfg.tier >= minTier`; with no qualifying non-Google model, policy holds only if the current model meets the floor and otherwise rejects with `NO_FLOOR_COMPLIANT_MODEL`. | `P4b never sends a sensitive session below Tier 3 (G2)` |
| G3 | `P2` provider-health fallback could pick the same provider. | `P2` now requires `cfg.provider !== curCfg.provider` and `cfg.tier >= minTier`; otherwise it holds and logs the reason. | `P2 provider-health fallback uses a different provider (G3)` |
| G4 | `P1` hard ceiling could downgrade below a `P5` floor. | `P1` now checks `minTier > 1` first and logs `BUDGET_CEILING_OVERRIDDEN_BY_FLOOR` instead of downgrading. | `P1 hard ceiling never downgrades below an active P5 floor (G4)` |
| G5 | No-model-fits fallback returned the default pinned model even above its prefix cap. | `pickModelForTier()` returns `null`; `PolicyDecision.rejected` is set with `NO_MODEL_FITS_PREFIX` and no call is sent. | `No allowed model fits an oversized prefix: reject instead of sending (G5)` |
| G6 | `breakEvenTurns` prose omitted the `+1` rebuild turn. | `src/switch-cost.ts` already used `ceil(penalty / saving) + 1`; `DESIGN.md` is aligned. | `Compaction immediately resets cache warmth ...` |
| G7 | A Level 2 child ran with `--no-extensions`, so it had no router. | The child is launched with `--extension <router entry>` and `COPPERLINE_POLICY_PATH`; nested `routed_subtask` is disabled in the child. | `Level 2 child loads the policy extension instead of no-extensions (G7)` |

**Residual gap (closed in Phase 4):** live Level 2 `routed_subtask` runs are now saved under `runs/phase4/probes/subtask-traces/` (non-sensitive child routed to `groq/openai/gpt-oss-20b:low` without overwriting `parent.receipt.json`) and `runs/phase4/probes/sensitive-subtask-traces/` (parent read `payments/ledger.py`, propagated `COPPERLINE_INHERITED_SENSITIVE_PATHS`, and child `PolicyEngine` overrode `rule-scorer` via `P3_SENSITIVE_PATH_FLOOR` to `google/gemini-3.5-flash:medium`).

## 2. Phase 0 / Phase 4 provider & platform gaps

- `google/gemini-4-hydrogen` returned `503 UNAVAILABLE` in both Phase 0 (`2026-12-08`, `runs/phase0/probes/cache-probe-hydrogen-503.jsonl`) and Phase 4 (`2026-12-10`, `runs/phase4/probes/hydrogen-liveness.console.jsonl`). Policy `1.1.0` replaced it with verified `google/gemini-3.5-flash` for Tier 3 / Config A.
- **Gemini Free Tier daily quota (`20 RPD`) risk for Phase 5:** during the Phase 4 sensitive-subtask probe (`runs/phase4/probes/sensitive-subtask-probe.console.jsonl`), the configured `GEMINI_API_KEY` hit `429 RESOURCE_EXHAUSTED: GenerateRequestsPerDayPerProjectPerModel-FreeTier, limit: 20` shared across `gemini-3.5-flash` / `gemini-3.6-flash` (while `gemini-3.1-pro-preview`, `gemini-4-carbon`, and `gemini-4-neon` have `limit: 0`). Unless a billed/higher-quota `GEMINI_API_KEY` is provided before Phase 5, Config A (`google/gemini-3.5-flash`) cannot complete a multi-task `HELDOUT.md` sweep.
- Live Pi compaction (`session_compact`) was attempted in `runs/phase4/probes/compact-traces/` with `--no-session`, where Pi returned `"Compaction cancelled"`. Compaction cache reset (`SwitchCostModel.recordCompaction()`) remains verified by code inspection and unit test (`test/router.test.ts`), not by a live compaction trace.
- The Phase 0 Harbor smoke uses `SmokePi` (a trivial extension), not `RoutedPi`. Phase 2 (`runs/phase2/routed-smoke-phase2/`) and Phase 4 (`runs/tuning/tuning-freezegun-rule-v2/`) prove full `RoutedPi` Harbor runs.
- The NVIDIA fallback (`nvidia/mistralai/mistral-large-4-1t-a52b`) `$0.00` prices are free-tier NIM values and were not billed.

## 3. Phase 2/3 status gaps

- The Phase 2 checklist previously named `e2e-subtask-1` and `phase2-routed-smoke-v3` as saved evidence; those runs do not exist and remain retracted. A real Docker/Harbor `RoutedPi` run now exists at `runs/phase2/routed-smoke-phase2/` (`1/1`, reward `1.0`, `0` exceptions) and local tests pass `20/20`. A live `routed_subtask` child run is still not saved (G7 residual).
- Sim Hours Admission has been run on the project card across two attempts (`interim/ADMISSION.md`): Attempt 1 (`2026-12-08`/`2026-12-09`, `56/100`) and Attempt 2 (`2026-12-09`, `60/100 · final`, all 4 scenarios `admitted` at `realism 60, sealed_half 60` after fixing `payments-on-the-cheap-lane` `v1.0.1` and adding `kb-sources` + 3-milestone trails). The card shows verdicts only, not report hashes. The world simplifies reality in the ways listed in `interim/SOURCES.md`.
- **Missing live Copperline solver plays (`interim/PLAYS.md`):** After clearing an older blocking `11/24/2026` `Read the slide graph` run (`01a20bb4-5ec1-7012-99b0-5550dcc2d5de`), `software/copperline-agent` remains a `draft` project world (`Your draft, read-only` modals with no Play button on `/practice/play`, and `My agents` only targets published practice/assigned scenarios). `/practice/runs` shows 0 Copperline runs, and Sim Hours Attempt 2's AI grader noted `"no player play signals are supplied"`. Live human/baseline debrief scores are therefore missing and honestly marked unavailable in `interim/PLAYS.md`.
- No held-out results exist yet; `HELDOUT.md` is awaiting the shared list. `RESULTS.md` and `FAILURES.md` are therefore empty of performance numbers.

## 4. Tuning, parity, and evaluation risks

- Thresholds (`cleanTurnsStreak = 3`, `maxBreakEvenTurnsForWarmSwitch = 3`, `editThrashRepeatCount = 2`, tuned `stalledTurnsThreshold = 5`) were exercised on only one non-held-out `SWE-rebench` task (`swe-rebench/spulec__freezegun-582`, `runs/tuning/tuning-freezegun-rule-v2/`, `1/1` passed, `$0.05301`). They have not been tuned across a multi-repo sample.
- The model pool uses a free Groq tier (`8,000 TPM`) and a free NVIDIA fallback. Free-tier limits are tight and can change; the `4,500`-token Groq cap is conservative per call but is not a per-minute token limiter.
- `SwitchCostModel` guesses warmth from elapsed time, prefix size, and `cache.minTokens` (`4,096` for `flash-lite`, `8,192` for `3.5-flash`). Even when warm, Gemini's implicit cache only caches the stable prefix block (`~2K–6.2K` tokens on `freezegun-582`) while billing the growing `~2.8K–3.6K` tail uncached at `10×`, causing actual call cost to average `~2.56×` the `stayEstimateUsd` on `tuning-freezegun-rule-v2`, and `3.5-flash` also dropped from `cacheRead: 8,860` to `0` on call 3 inside its `300s` TTL (`runs/phase4/probes/cache-probe-flash-35-12k.jsonl`).
- In Pi `1.8.0`, throwing from a `turn_end` hook does not stop Pi from sending the next request on non-sensitive `P5` `NO_FLOOR_COMPLIANT_MODEL` decisions (observed on `tuning-freezegun-rule-v2` turns 1 and 5–15). `src/index.ts` calls `ctx.abort()` on `P3` sensitive-path rejections and `NO_MODEL_FITS_PREFIX` so security/prefix caps halt execution, while leaving `P5` mid-tool-loop rejections non-aborting rather than killing solvable Tier 2 tasks.
- The `llm-classifier` engine was verified live on a local Docker probe (`runs/phase4/probes/llm-classifier-traces/`), not on a full `SWE-rebench` Harbor run; its classifier call cost/latency is not included in `RuleScorerEngine` runs.
- The held-out list has not been issued. Until it is, no claim about held-out accuracy, savings, or pass rates can be made.
