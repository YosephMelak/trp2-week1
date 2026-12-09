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

**Residual gap (still open):** the G7 fix is verified at the argv/unit level, and the Harbor smoke proves the parent router loads, but no saved run actually invokes `routed_subtask` and observes a live child enforcing the floor. That live Level 2 run remains for Phase 4/5.

## 2. Phase 0 evidence gaps

- `google/gemini-4-hydrogen` returned `503 UNAVAILABLE` during the cache probe. Its cache row is from published policy values, not a successful live probe. The failed run is kept at `runs/phase0/probes/cache-probe-hydrogen-503.jsonl`.
- The Phase 0 Harbor smoke uses `SmokePi` (a trivial extension), not `RoutedPi`. It proves the container + plugin-load path. A full `RoutedPi` held-out sweep belongs to Phase 5.
- The NVIDIA fallback's `$0.00` prices are free-tier values and were not billed.

## 3. Phase 2/3 status gaps

- The Phase 2 checklist previously named `e2e-subtask-1` and `phase2-routed-smoke-v3` as saved evidence; those runs do not exist and remain retracted. A real Docker/Harbor `RoutedPi` run now exists at `runs/phase2/routed-smoke-phase2/` (`1/1`, reward `1.0`, `0` exceptions) and local tests pass `20/20`. A live `routed_subtask` child run is still not saved (G7 residual).
- Sim Hours Admission has been run on the project card across two attempts (`interim/ADMISSION.md`): Attempt 1 (`2026-12-08`/`2026-12-09`, `56/100`) and Attempt 2 (`2026-12-09`, `60/100 · final`, all 4 scenarios `admitted` at `realism 60, sealed_half 60` after fixing `payments-on-the-cheap-lane` `v1.0.1` and adding `kb-sources` + 3-milestone trails). The card shows verdicts only, not report hashes. The world simplifies reality in the ways listed in `interim/SOURCES.md`.
- **Missing live Copperline solver plays (`interim/PLAYS.md`):** After clearing an older blocking `11/24/2026` `Read the slide graph` run (`01a20bb4-5ec1-7012-99b0-5550dcc2d5de`), `software/copperline-agent` remains a `draft` project world (`Your draft, read-only` modals with no Play button on `/practice/play`, and `My agents` only targets published practice/assigned scenarios). `/practice/runs` shows 0 Copperline runs, and Sim Hours Attempt 2's AI grader noted `"no player play signals are supplied"`. Live human/baseline debrief scores are therefore missing and honestly marked unavailable in `interim/PLAYS.md`.
- No held-out results exist yet; `HELDOUT.md` is awaiting the shared list. `RESULTS.md` and `FAILURES.md` are therefore empty of performance numbers.

## 4. Tuning and evaluation risks

- Thresholds (`cleanTurnsStreak = 3`, `maxBreakEvenTurnsForWarmSwitch = 3`, `editThrashRepeatCount = 2`, etc.) are policy choices, not yet tuned on non-held-out `SWE-rebench` tasks. They may be wrong.
- The model pool uses a free Groq tier and a free NVIDIA fallback. Free-tier limits are tight and can change; the `4,500`-token Groq cap is deliberately conservative but is not a per-minute token limiter.
- `SwitchCostModel` guesses warmth from elapsed time and prefix size. It does not hash the prefix or verify provider cache state before a decision; a provider-side miss inside the TTL window can make a “warm” estimate wrong.
- The `llm-classifier` engine adds a hosted classifier call. Its cost and latency are not yet included in the held-out results.
- The held-out list has not been issued. Until it is, no claim about held-out accuracy, savings, or pass rates can be made.
