# Known gaps (`KNOWN_GAPS.md`)

This file discloses every known limitation, edge case, and untested path. It is deliberately blunt: an undisclosed gap is worse than a disclosed one.

## 1. Phase 1 paper/code parity gaps (deferred to Phase 4)

The Phase 1 exit gate locks the policy and interfaces on paper. The Phase 2 code exists, but the following code paths do not yet match the paper policy. They are recorded here and are not silently treated as fixed.

| # | Gap | Evidence / code path | Effect | Planned fix |
| :--- | :--- | :--- | :--- | :--- |
| G1 | Windows backslash paths can bypass the sensitive-path matcher. | `src/signals.ts` `checkSensitiveText()` lowercases and uses `includes(pattern)` with `payments/` etc.; it does not normalize `\` to `/`. | A task that touches `payments\ledger.ts` may not set `sensitivePathLock`. | Phase 4: normalize separators before matching; add a regression test with `payments\ledger.ts`, `auth\login.py`, and `.env`. |
| G2 | `P4b` non-Google fallback can go below a Tier 3 sensitive floor. | `src/policy-engine.ts` filters `cfg.tier >= Math.min(2, minTier)`, so a `minTier = 3` lock can select Tier 2 NVIDIA. | A locked session that needs a mid-tool-loop switch can run at Tier 2. | Phase 4: require `cfg.tier >= minTier`; if no non-Google model qualifies, hold only when the current model already satisfies the floor, otherwise reject and request a context reset. |
| G3 | `P2` provider-health fallback can pick the same provider. | `src/policy-engine.ts` uses `Object.entries(...).find(...)` without comparing `cfg.provider` to the failing model's provider. | A Google outage can “fall back” to another Google model, which does not address the outage. | Phase 4: prefer a different provider; hold and alert if none qualifies. |
| G4 | `P1` hard ceiling can downgrade below a `P5` step-up floor. | `src/policy-engine.ts` `P1` branch runs when `!sensitivePathLock`, even if `minTier = 3` came from consecutive failures or edit thrash. | A failing task can be forced back to Tier 1 at the `$1.50` ceiling, contrary to `P5` precedence. | Phase 4: make `P1` respect `minTier`; exceed the ceiling and alert when a higher floor requires Tier 3. |
| G5 | No-model-fits-prefix fallback can return the default pinned model even when it exceeds `maxPrefixTokens`. | `src/policy-engine.ts` `pickModelForTier()` returns `defaultPinnedModel` when no candidate fits. | An oversized prefix could be sent instead of being rejected. | Phase 4: return `NO_MODEL_FITS_PREFIX` and abort the call. |
| G6 | `breakEvenTurns` formula in early design prose omitted the `+1` rebuild turn. | `src/switch-cost.ts` uses `ceil(penalty / saving) + 1`; `DESIGN.md` is now aligned. | Documentation only; fixed in this Phase 1 audit. | Closed in `DESIGN.md`; code already matches. |
| G7 | A Level 2 child runs with `--no-extensions`, so it has no router. | `src/subtask-runner.ts` builds the child args with `--no-session --no-extensions`; `PREDICTIONS.md` documents the payments scenario. | If the parent’s spec names no sensitive path and the child opens one itself, the child can run below the Tier 3 floor. | Phase 4: run the child with a policy extension, or pre-scan discovered paths and re-dispatch; add a regression test. |

## 2. Phase 0 evidence gaps

- `google/gemini-4-hydrogen` returned `503 UNAVAILABLE` during the cache probe. Its cache row is from published policy values, not a successful live probe. The failed run is kept at `runs/phase0/probes/cache-probe-hydrogen-503.jsonl`.
- The Phase 0 Harbor smoke uses `SmokePi` (a trivial extension), not `RoutedPi`. It proves the container + plugin-load path. A full `RoutedPi` held-out sweep belongs to Phase 5.
- The NVIDIA fallback's `$0.00` prices are free-tier values and were not billed.

## 3. Phase 2/3 status gaps

- The Phase 2 checklist previously named `e2e-subtask-1` and `phase2-routed-smoke-v3` as saved evidence, but no such run directory exists under `runs/`. The local unit tests pass (`9/9`); a saved Docker/Harbor `RoutedPi` run is still required. The checklist has been corrected.
- `interim/ADMISSION.md` is a placeholder until the automatic Admission check is actually run. The Sim Hours precheck (`0 errors / 0 warnings`) is not the same as Admission.
- No held-out results exist yet; `HELDOUT.md` is awaiting the shared list. `RESULTS.md` and `FAILURES.md` are therefore empty of performance numbers.

## 4. Tuning and evaluation risks

- Thresholds (`cleanTurnsStreak = 3`, `maxBreakEvenTurnsForWarmSwitch = 3`, `editThrashRepeatCount = 2`, etc.) are policy choices, not yet tuned on non-held-out `SWE-rebench` tasks. They may be wrong.
- The model pool uses a free Groq tier and a free NVIDIA fallback. Free-tier limits are tight and can change; the `4,500`-token Groq cap is deliberately conservative but is not a per-minute token limiter.
- `SwitchCostModel` guesses warmth from elapsed time and prefix size. It does not hash the prefix or verify provider cache state before a decision; a provider-side miss inside the TTL window can make a “warm” estimate wrong.
- The `llm-classifier` engine adds a hosted classifier call. Its cost and latency are not yet included in the held-out results.
- The held-out list has not been issued. Until it is, no claim about held-out accuracy, savings, or pass rates can be made.
