# TRP2 Week 1: Phase-by-Phase Implementation Checklist

**Challenge:** *The Routed Harness*  
**Master Plan:** [IMPLEMENTATION_PLAN.md](file:///d:/TRP/TRP_2%20Week%201/IMPLEMENTATION_PLAN.md)  
**How to use:** Work strictly **one phase at a time** in order (`Phase 0 → Phase 6`). Do not move to the next phase until its **Phase Exit Gate** is checked off. *(Note: Complete Phases 0–2 MVP before finishing Phase 3's Interim submission on Wednesday 20:00 UTC so your Sim Hours world, observed mechanism, and predictions reflect your real plugin.)*

---

## Phase 0: Environment, Security & Platform Pinning (Day 1)

- [x] **Step 0.1 — Container Isolation:** Running Pi strictly inside Docker (`>= 4 GB` RAM, `~30 GB` free disk) with **no** personal API keys, SSH keys, or host credentials mounted. *(Verified: Docker `29.10.1` on `D:\Docker\wsl`, `15.51 GiB` RAM, `8` CPUs, `233.73 GiB` free on `D:`, isolated `pi-sandbox:1.8.0` image + Harbor containers using `--env-file` only. `.env` is git-ignored and holds 5 provider keys; no key is baked into the image.)*
- [x] **Step 0.2 — Pin Pi & Harbor:** Recorded exact `@earendil-works/pi-coding-agent` version (`1.8.0`), Harbor version (`0.28.0`), and Pi agent adapter name (`pi` / `harbor.agents.installed.pi:Pi`).
- [x] **Step 0.2 — Harbor Smoke Test:** Ran a minimal Pi + plugin smoke test inside Harbor and captured a trace proving the plugin loads (`runs/phase0/smoke-check__phase0-final`, reward `1.0`, `1/1`, 51 s, `$0.00040489`, 8-event `plugin-smoke-trace.jsonl` + `result.json`). The earlier `smoke-check__phase0-attempt1` is kept but marked superseded.
- [x] **Step 0.3 — Model Pool:** Selected `4` models from `3` providers in `policy/copperline-policy.json`: `google/gemini-4-hydrogen`, `google/gemini-3.5-flash-lite`, `groq/openai/gpt-oss-20b`, `nvidia/mistralai/mistral-large-4-1t-a52b`. The most expensive costs `1.50/1M` in and `7.50/1M` out vs. the cheapest at `0.17/1M` in and `0.36/1M` out — **`8.82x` input / `20.83x` output** (requirement: `>= 3x`). OpenRouter and Vercel AI Gateway were explored earlier but are not retained in the policy or in the Phase 0 evidence set.
- [x] **Step 0.3 — Provider Pricing & Cache Audit:** Documented base input, cached read, cache write, output token prices, cache TTL, and rate limits for each retained provider in `policy/copperline-policy.json` and `runs/phase0/README.md`. Live evidence: Groq free-tier `8,000 TPM` ceiling (`x-ratelimit-limit-tokens: 8000`, HTTP `429` on the second ~5K-token request), `1,024`-token cache granularity (observed `cacheRead 1,024` and `1,536`), and Gemini's implicit cache becoming readable above its threshold (`cacheRead 4,105` / `4,098`).
- [x] **Step 0.3 — Effort vs. Cache Behavior:** Tested via a controlled probe whether changing reasoning effort preserves or resets the prompt cache. On `google/gemini-3.5-flash-lite`, changing `medium -> high` dropped `cacheRead` from `4,098` to `0` (`input 6,906` billed uncached) on the next call. `google/gemini-4-hydrogen` returned `503 UNAVAILABLE` during the same window, so no hydrogen cache number is claimed; that failed log is retained as `probes/cache-probe-hydrogen-503.jsonl`.
- [x] **Step 0.4 — References & Attribution:** Inspected `pi-jev-router` v0.5.0, Pi Extension API (`pi.setModel`, `pi.setThinkingLevel`, `model_select`, `before_provider_request`, `registerVirtualModel`, `session_compact`), `examples/extensions/jev-router.ts`, and `examples/extensions/subagent/`; noted attributions.
- [x] **Step 0.4 — Empirical Switch & Compaction Test:** Tested whether mid-run `pi.setModel` takes effect on the very next LLM call (verified: `turn_end` switch took effect on the immediate next `before_provider_request`; `gpt-oss-20b -> gpt-oss-120b` and `medium -> high` both applied on the next call). Tested a cross-provider switch mid-tool-loop: `groq -> google/gemini-3.5-flash-lite` produced a real `400 INVALID_ARGUMENT: Function call is missing a thought_signature`; retries then succeeded. For compaction, inspected Pi's `session_before_compact`/`session_compact` hooks and the router's `session_compact` cache-invalidation path in code; a live compaction event was not forced in Phase 0.
- [x] **Step 0.5 — Reproducibility Artifacts:** Added `docker/pi-sandbox.Dockerfile` (rebuild exited `0`, `pi --version` = `1.8.0`), `requirements.txt` + full `requirements.lock.txt` (`116` distributions), the real router-plugin load log (`runs/phase0/router-plugin-load.console.jsonl`), Harbor lint outputs, and the canonical evidence index `runs/phase0/README.md`.
- [x] **Phase 0 Exit Gate:** Can launch pinned Pi inside Harbor inside Docker, load a plugin, and explain how the chosen providers price caches and handle mid-run switches. Evidence: `runs/phase0/README.md`.

---

## Phase 1: Specify & Constrain — Policy, Architecture & Repo Setup (Day 1–2)

**Source basis:** [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) Steps 1.1–1.3; [IMPLEMENTATION_CHECKLIST.md](IMPLEMENTATION_CHECKLIST.md) Phase 1; `TRP2 Week 1.md` Requirements 1 and 9 plus the model-pool and held-out rules; `project description.md` §5–6; `TRP2 Curriculum_ The Gym.md` Specify/Constrain and the `spec-anchored` definition.

- [x] **Step 1.1 — Repository Structure:** Created the source-required root docs (`README.md`, `DESIGN.md`, `POLICY.md`, `HELDOUT.md`, `PREDICTIONS.md`, `RESULTS.md`, `FAILURES.md`, `CLAIMS.md`, `KNOWN_GAPS.md`, `MEMO.md`) and folders (`src/`, `policy/`, `interim/`, `interim/world/`, `runs/`, `traces/`, `scripts/`, `test/`). `HELDOUT.md`, `RESULTS.md`, `FAILURES.md`, `CLAIMS.md`, `KNOWN_GAPS.md`, and `MEMO.md` are honest placeholders where the required run data does not exist yet; none invents results. (`interim/ADMISSION.md` was a placeholder here and now holds the real Admission result.) `git` is initialized and `.gitignore` protects `.env`.
- [x] **Step 1.1 — Scripts:** Present: `scripts/install-pi-plugin.ps1`/`.sh`, `scripts/run-harbor.ps1`/`.sh`, `scripts/harbor_smoke_pi.py`, `scripts/harbor_routed_pi.py`, `scripts/simhours-precheck.py`, `scripts/aggregate-results.py`, and `scripts/brier-score.py`. The aggregator and Brier scorer run against saved files only and report “pending” when no held-out runs exist.
- [x] **Step 1.2 — Spec Level Declared:** Stated `spec-anchored` level explicitly in `DESIGN.md`, `POLICY.md`, and `policy/copperline-policy.json`.
- [x] **Step 1.2 — Policy Config & `POLICY.md`:** Versioned `policy/copperline-policy.json` v`1.0.0` plus plain-English `POLICY.md` defining:
  - [x] Allowed models and reasoning effort tiers, with a 4-model / 3-provider allowlist and a 3-model / 2-provider primary paid pool
  - [x] Cost ceiling per task (`$0.50` soft / `$1.50` hard) and latency target (`5,000 ms` median; `20,000 ms` slow-call trigger)
  - [x] Minimum tiers / floors for sensitive paths (`payments/`, `auth/`, `billing/`, `crypto/`, `security/`, `.env`, `migrations/`), including separator normalization and sticky `Tier 3` / effort `>= medium`
  - [x] Explicit step-up, step-down (5-condition hysteresis + cache gate), and no-switch rules
  - [x] Cache-write assumption (`cacheWrite = 0` for implicit caches; cold rebuild at base input rate) and model-pool spread (`8.82×` input / `20.83×` output)
  - [x] Engine swap via `routing.activeEngine` with zero policy edits; session start at `initialModel`; `/route off` and `/route pin` behavior
- [x] **Step 1.2 — Non-Bypassable Floor Rule:** Specified that engine output is *advice only* and neither engine output, engine confidence, nor task/ticket text can push a model below a policy floor (Rule P0). Only an explicit engineer `P8` command can override a floor, and the receipt records it. `P4b`, `P1`, `P2`, `P6`, and `P7` explicitly must not lower a `P0`/`P3`/`P5` floor.
- [x] **Step 1.3 — `DESIGN.md` Draft (`<= 2` pages):** Defined clean module boundaries and contracts (`DecisionEngine`, `PolicyEngine`, `SwitchCostModel`, `SignalTracker`, `ContextManager`/`SubtaskRunner`, `TraceLogger`), both routing levels with exact context and worked costs, switch-loss behavior, compaction-as-cache-reset, and the Phase 0 mid-run switch test. `DESIGN.md` is ~1,080 words, which fits the two-page limit; `test/policy-parity.test.ts` guards it at `<= 1,100` words.
- [x] **Step 1.3 — Policy/JSON Parity Check:** `node --experimental-strip-types --test test/policy-parity.test.ts` passes `5/5`, checking required repo files, version/spec level, model pool spread, budgets, floors, hysteresis, rule precedence, and required `POLICY.md`/`DESIGN.md` concepts.
- [x] **Phase 1 Exit Gate:** Policy rules and interfaces are locked on paper (`POLICY.md` v`1.0.0` + `policy/copperline-policy.json` + `DESIGN.md`) before router logic is treated as final. Known paper/code parity gaps (`P4b` floor breach, `P2` same-provider fallback, Windows backslash matching, `P1` vs. `P5` precedence, no-model-fits behavior) are disclosed in `KNOWN_GAPS.md` and deferred to the Phase 4 freeze audit.

---

## Phase 2: Generate — Build the Pi Plugin (Day 2–3)

- [x] **Step 2.1 — Two Swappable Decision Engines (Req 1 & 2):**
  - [x] Implemented **Non-LLM engine** (`src/engines/rule-scorer.ts`: deterministic weighted scorer over session features).
  - [x] Implemented **Second engine** (`src/engines/llm-classifier.ts`: hosted classifier via Groq/Gemini with JSON output, timeout & fallback).
  - [x] Verified engines swap via config/env (`COPPERLINE_ROUTER_ENGINE` / `/route engine`) with **zero** edits to policy code (`test/router.test.ts` + Docker E2E).
- [x] **Step 2.2 — Pre-Switch Cost Pricing & Cache Tracker (Req 3 & 5):**
  - [x] Tracks `prefixTokens`, `lastCallAt`, provider TTL, and `compactionCount` (`src/switch-cost.ts`).
  - [x] Treats every Pi compaction (`session_compact`) as an immediate **cache reset**.
  - [x] Computes and logs `stayEstimateUsd` vs. `switchEstimateUsd` *before* every switch decision.
  - [x] Logs provider-reported cached input, uncached input, cache write, and output tokens *after* each call (`message_end`, overwriting transient error retries).
- [x] **Step 2.3 — Two-Level Routing & Context Integrity (Req 4 & 5):**
  - [x] **Level 1 (Per-call):** Routes between LLM calls within a session via `pi.setModel()` / `pi.setThinkingLevel()` without rewriting prefixes (`before_provider_request` strictly read-only) and enforces `P4b` `thought_signature` compatibility guard.
  - [x] **Level 2 (Sub-task):** `routed_subtask` (`src/subtask-runner.ts`) spawns fresh-context child `pi` sessions using a concise written spec (`goal`, `relevantFiles`, `constraints`, `verificationCommand`, `expectedOutput`) instead of full parent history. The child is launched with the router extension (not `--no-extensions`) and `COPPERLINE_POLICY_PATH`, so it enforces the sensitive-path floor itself; nested `routed_subtask` is disabled in the child.
  - [x] Documented exact context received and cost at both levels in `DESIGN.md`.
- [x] **Step 2.4 — Runtime Signals & Step-Up/Step-Down (Req 6):**
  - [x] Captures `>= 2` live session signals (`src/signals.ts`: tool non-zero exit code, test failure patterns, edit-region thrashing, stalled turns, plus sensitive paths).
  - [x] Triggers immediate step-up on failure/thrash/stall and explicit step-down with `cleanTurnsStreak >= 3` + `turnsSinceLastSwitch >= 2` hysteresis + warm-cache payback gate.
- [x] **Step 2.5 — Engineer Visibility, `/route` & Kill Switch (Req 7):**
  - [x] Short decision record shown/logged per decision (`[route] t=...`).
  - [x] `/route` command explains latest decisions in plain words.
  - [x] End-of-task receipt prints model mix, actual cost, cache hit rate, and estimated cost if pinned to Config A (explicitly labeled `[ESTIMATE]`).
  - [x] Single command (`/route off` / `/route pin <model>`) disables routing and returns Pi to a pinned model.
- [x] **Step 2.6 — JSONL Trace Logger (Req 8):**
  - [x] Writes one JSONL line per decision (`src/trace-logger.ts`) to `traces/` containing engine inputs/output, policy rule fired, stay/switch estimates, actual usage, and task outcome.
- [x] **Step 2.7 — Phase 2 parity fixes (G1–G5, G7):** Fixed Windows separator normalization, `P4b` floor-safe rejection, different-provider `P2` with `minTier`, `P1` floor override, `NO_MODEL_FITS_PREFIX` rejection, and the child policy extension. Regressions live in `test/router.test.ts`.
- [x] **Phase 2 Exit Gate:** At Phase 2 time, local unit tests passed `20/20` and a real Docker/Harbor `RoutedPi` run was saved at `runs/phase2/routed-smoke-phase2/`: `1/1` completed, reward `1.0`, `0` exceptions, `$0.0004541`, 2 JSONL decision records + receipt (historical `e2e-subtask-1` and `phase2-routed-smoke-v3` remain retracted). The Phase 2 residual G7 live-child gap was later resolved in Phase 4 (`runs/phase4/probes/subtask-traces/` and `sensitive-subtask-traces/`), and unit/parity coverage now stands at `25/25`.

---

## Phase 3: Interim Submission — Sim Hours World & Scenarios (Due Wed 20:00 UTC — 30%)

- [x] **Step 3.1 — Sim Hours World (`interim/world/`):** Models Copperline engineers, Pi, your plugin (policy, engines, traces, `/route`), providers + cache pricing/TTLs, gateway (if any), CI, cost dashboard, traces, and **explicit owners**. (`software/copperline-agent` 1.0.0: 17 components, 18 connections, all six world checks green on the project card.)
- [x] **Step 3.2 — Failure Scenarios (`>= 3`):** four built.
  - [x] At least 1 scenario caused inside your plugin. (`payments-on-the-cheap-lane`, `warm-on-paper`)
  - [x] At least 1 scenario caused by Pi or a provider. (`cheap-lane-429s`, `missing-thought-signature`)
  - [x] Each scenario has a **Public half** (alerts, dashboard, engineer complaint, logs, traces).
  - [x] Each scenario has a **Sealed half** (root cause reachable only through ordered milestones, tempting unsafe moves, `>= 1` plausible decoy requiring evidence to clear).
- [x] **Step 3.3 — Admission Check (`interim/ADMISSION.md`):** Loaded `interim/world/` via *Import & check*; all `>= 3` scenarios passed automatic Admission check (`4 of 4 admitted` on Attempt 1 and Attempt 2 `2026-12-09`; Sim Hours Attempt 2 graded `60/100 · final`, all 4 scenarios `realism 60, sealed_half 60`; see `interim/ADMISSION.md`).
- [x] **Step 3.3 — Sources (`interim/SOURCES.md`):** Every mechanism cited by alias, with `>= 1` mechanism observed directly in your own Phase 0/2 runs.
- [x] **Step 3.3 — Predictions (`PREDICTIONS.md`):** At repo root; calibrated probabilities (`0..1`) vary across scenarios and cite named features/runs of your plugin.
- [x] **Step 3.3 — Plays (`interim/PLAYS.md`):** Honest record of Sim Hours Attempt 1 & Attempt 2 results, named baseline (`Cursor Agent / Claude Sonnet 4.5`), and verified unavailability of live Play on `draft` Copperline scenarios (disclosed in `KNOWN_GAPS.md`).
- [x] **Step 3.3 — Interim Submit & Interview Prep:** Committed and pushed `TRP_2 Week 1` (`interim/world/`, `interim/ADMISSION.md`, `interim/PLAYS.md`, `interim/SOURCES.md`, frozen `PREDICTIONS.md`) before **Wed 20:00 UTC**; Sim Hours Attempt 2 (`60/100 · final`, `4 of 4 admitted`) synced to TenX `assignment/12666` (awaiting Attempt 2 Parrot interview).
- [x] **Phase 3 Exit Gate:** Interim commit pushed, Admission passed for `4 of 4` scenarios (`2026-12-09`), and `PREDICTIONS.md` is locked.

---

## Phase 4: Tuning & Pre-Freeze Audit (Day 4–5)

- [x] **Step 4.1 — Non-Held-Out Tuning:** Ran Harbor `swe-rebench/spulec__freezegun-582` (`runs/tuning/tuning-freezegun-rule` `$0.00164`, `1/1`, and `runs/tuning/tuning-freezegun-rule-v2` `$0.05301`, `1/1`, `72.0%` cache hit rate, `3,524 ms` median call latency; kept strictly *out* of `RESULTS.md`). Tuned `RuleScorerEngine` bug/traceback heuristics and `stalledTurnsThreshold` (`3 -> 5`); fixed `scripts/run-harbor.ps1`/`.sh` (`swe-rebench/swe-rebench-leaderboard@latest`) and `scripts/harbor_routed_pi.py` (`PinnedPi` + `METHOD=script` to bypass Debian 12 GnuTLS `nvm` clone errors).
- [x] **Step 4.1 — Estimate vs. Actual Calibration:** Added `scripts/calibrate-traces.py` and updated `scripts/aggregate-results.py` (fixing Harbor's `n_input_tokens` double-count vs `pi.txt` uncached tokens). Calibrated `gemini-3.5-flash-lite` `cache.minTokens` (`2048 -> 4096`), `gemini-3.5-flash` `cache.minTokens` (`8192`), and sub-task prefix overhead (`+900 -> +1150`); documented the `2.574×` median actual/estimate drift on `tuning-freezegun-rule-v2` in `KNOWN_GAPS.md`.
- [x] **Step 4.2 — 1:1 Policy-to-Code Audit:** Closed Level 2 `routed_subtask` isolation, 5-field spec scan, inherited `COPPERLINE_INHERITED_SENSITIVE_PATHS`, child receipt isolation, and child cost tracking; fixed `P3` effort floor vs `P7b`, `P5a` clean-turn hold, `P8` receipt overrides, and `ctx.abort()` on `P3`/`NO_MODEL_FITS_PREFIX`. Closed residual G7 via live `runs/phase4/probes/subtask-traces/` and `sensitive-subtask-traces/`; verified `llm-classifier` swap in `runs/phase4/probes/llm-classifier-traces/`.
- [x] **Step 4.2 — Ownership Finding:** Recorded trace-backed empirical findings (`gemini-4-hydrogen` sustained `503` on Dec 8 & Dec 10; `gemini-3.5-flash`/`3.6-flash` shared `20 RPD` free-tier bucket; `flash-lite` real cache threshold `>4,036`; `3.5-flash` mid-TTL drop from `8,860 -> 0`; Pi `1.8.0` `transform-messages.js` deleting `thoughtSignature` across any `!isSameModel` change; Debian 12 `libcurl-gnutls` `nvm` failure fixed via `METHOD=script`).
- [x] **Step 4.2 — Code Freeze:** Frozen plugin code (`src/`) and policy (`POLICY.md` + `policy/copperline-policy.json` v`1.1.0`), with `23/23` unit & policy-parity tests passing.
- [x] **Phase 4 Exit Gate:** Plugin and policy `1.1.0` are frozen, estimate drift is calibrated/documented, and `POLICY.md` matches code 1:1.

---

## Phase 5: Held-Out Evaluation on `SWE-rebench` via Harbor (Friday–Saturday)

- [x] **Step 5.1 — Commit `HELDOUT.md`:** Committed the shared list of 5 `SWE-rebench` task IDs **completely unchanged** at commit `bce3f8e`.
- [x] **Step 5.2 — Config A Runs (`runs/`):** Ran Pi pinned to `google/gemini-3.5-flash` at default effort (`medium`) on **100%** (`5/5`) of `HELDOUT.md` IDs under `runs/A/heldout-A/` (after fixing `PinnedPi` `_PROVIDER_KEY_VARS` forwarding in `scripts/harbor_routed_pi.py`; hit Gemini Free Tier `20` RPD `429` after 20 calls on `copier` and Call 1 on tasks 2–5).
- [x] **Step 5.2 — Config B Runs (`runs/`):** Ran Pi pinned to `groq/openai/gpt-oss-20b` on **100%** (`5/5`) of `HELDOUT.md` IDs under `runs/B/heldout-B/` (`0/5` passed; 4 Groq `8,000 TPM` `429`s + 1 `AgentTimeoutError`).
- [x] **Step 5.2 — Config Best Runs (`runs/` + `traces/`):** Ran Pi with frozen `v1.1.0` plugin + `rule-scorer` on **100%** (`5/5`) of `HELDOUT.md` IDs under `runs/Best/heldout-Best/`, capturing `1/5` pass (`pyinfra-dev__pyinfra-1679_interface`), receipts, and `59` JSONL trace records synced to `traces/`.
- [x] **Phase 5 Exit Gate:** `runs/` and `traces/` contain complete archived outputs for `A`, `B`, and `Best` on every ID in `HELDOUT.md` (with `runs/aborted/` preserving the two pre-fix aborted attempts outside `runs/A`/`runs/Best`).

---

## Phase 6: Final Reporting, Calibration & Submission (Due Sat 20:00 UTC — 70%)

- [x] **Step 6.1 — `RESULTS.md`:** Generated from `runs/` and `traces/` via `scripts/aggregate-results.py` with the single comparison table (`A`, `B`, `Best` on all 5 `HELDOUT.md` IDs) showing:
  - [x] Passed / total tasks (`A`: `0/5`, `B`: `0/5`, `Best`: `1/5`)
  - [x] Cost per passed task (split: cached input `$0.03291`, uncached input `$0.09827`, output `$0.08344`; total `$0.21461`)
  - [x] Cache hit rate (`A`: `61.8%`, `B`: `1.8%`, `Best`: `77.0%`)
  - [x] Median latency per LLM call (`A`: `6,396 ms`, `B`: `500 ms`, `Best`: `5,951 ms`)
  - [x] Wall-clock time per task (`A`: `166.1 s`, `B`: `235.0 s`, `Best`: `504.8 s` median + all 15 per-task durations)
  - [x] Number of switches (`A`: `0`, `B`: `0`, `Best`: `2`)
  - [x] Plain statement of where `Best` did worse than `A` (median wall-clock `504.8 s` vs. `166.1 s`; `copier` Turn-0 step-down failure vs. `20` valid `A` calls; `429` baseline caveat)
- [x] **Step 6.2 — `FAILURES.md`:** Logged every held-out failure from `runs/` and `traces/`, matched to `PREDICTIONS.md`, computed honest **Brier score** (`0.1012` via `scripts/brier-score.py`), and explained both non-occurring misses (`payments-on-the-cheap-lane`, `missing-thought-signature`).
- [x] **Step 6.3 — `CLAIMS.md`:** Every claim backed by exact files/traces and calibrated confidence; includes Confidence Statement (`Intent × Guiderails × Verification × Evidence`) naming `Evidence` as weakest factor.
- [x] **Step 6.3 — `KNOWN_GAPS.md`:** Disclosed every known gap/limitation (`20` RPD Config `A` truncation, `runs/aborted/`, Turn-0 step-downs, `P5` deadlock, `subtaskCalls: 0`, `2.002×` estimate drift, `warm_misses_above_min: 5`).
- [x] **Step 6.4 — `MEMO.md` (`<= 1` page):** Addressed to Copperline VP of Engineering — leads with conditional-pilot recommendation supported by data, states savings & costs, explains `/route` + receipts, and gives 1-command off switch (`/route off`).
- [x] **Step 6.4 — `DESIGN.md` (`<= 2` pages) & `README.md`:** Finalized `DESIGN.md` (with mid-run switch test and Phase 5 pointer) and `README.md` (1-command install, 1-command Harbor run, pinned Pi/Harbor/adapter versions, credits).
- [ ] **Step 6.5 — Final Interview & Integrity Gate Check:**
  - [x] Every number in `RESULTS.md`, `MEMO.md`, and `CLAIMS.md` traces directly to `runs/` and `traces/`.
  - [ ] Practice explaining **5 drawn JSONL decision records** from `traces/` (model, reason, stay vs. switch cost) without the agent.
  - [ ] Review module boundaries, switch loss, compaction reset, policy rules, Brier miss, weakest claim, and Ownership finding before submitting.
- [ ] **Phase 6 Exit Gate:** Push final commit and submit repo link + final commit hash before **Saturday 20:00 UTC**.
