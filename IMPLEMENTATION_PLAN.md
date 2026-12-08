# TRP2 Week 1: Step-by-Step Implementation Plan

**Challenge:** *The Routed Harness* — Build a Pi plugin that routes each LLM call and sub-task to a model and reasoning effort, and prove on held-out `SWE-rebench` tasks what it saves and what it costs.  
**Source Documents:** [TRP2 Week 1.md](file:///d:/TRP/TRP_2%20Week%201/TRP2%20Week%201.md) & [TRP2 Curriculum_ The Gym.md](file:///d:/TRP/TRP_2%20Week%201/TRP2%20Curriculum_%20The%20Gym.md)

---

## 0. Guiding Principles (From *The Gym*)

Every step of this project follows TRP2's **Agentic Delivery Loop** and **Code Confidence** model:

1. **Agentic Delivery Loop:** `Specify → Constrain → Generate → Verify → Record → Learn`
2. **Code Confidence Equation:** $\text{Code confidence} = \text{Intent} \times \text{Guiderails} \times \text{Verification} \times \text{Evidence}$ (if any term is zero, confidence is zero).
3. **Spec Level:** Declare **Spec-anchored** (Böckeler 2025) — `DESIGN.md` and `POLICY.md` stay synchronized with the code throughout the week.
4. **Calibration Over Optimism:** If routing does not pay on the held-out tasks, report that honestly. Undisclosed gaps cap *every* rubric row at `3/5`; fabricated numbers disqualify the submission.
5. **Comprehension:** Any code written by an agent must be fully understood, traceable, and explainable by you without the agent during the Parrot interviews.

---

## Timeline & Submission Milestones

| Milestone | Deadline | Weight | Core Output |
| :--- | :--- | :--- | :--- |
| **Phase 0–2** | Mon–Wed | Build | Containerized Pi + Harbor setup, plugin architecture, core router MVP |
| **Phase 3 (Interim)** | **Wednesday 20:00 UTC** | **30%** | Sim Hours `interim/world/`, ≥3 admitted scenarios, `ADMISSION.md`, `SOURCES.md`, `PREDICTIONS.md` + Parrot Interview |
| **Phase 4** | Thu–Fri | Tune | Non-held-out `SWE-rebench` tuning, trace validation, policy/code parity audit, freeze code |
| **Phase 5–6 (Final)** | **Saturday 20:00 UTC** | **70%** | Held-out runs (`A`, `B`, `Best`) on `HELDOUT.md`, `RESULTS.md`, `FAILURES.md` (Brier score), `CLAIMS.md`, `KNOWN_GAPS.md`, `MEMO.md` + Parrot Interview |

---

## Phase 0: Environment, Security & Platform Pinning (Day 1)

**Goal:** Establish a safe, reproducible testbed and verify how Pi, Harbor, and your providers actually behave before writing router logic.

### Step 0.1 — Provision Isolated Container Environment
- Run Pi strictly inside a **Docker container** with **no personal API keys, SSH keys, or host credentials** mounted (Pi has no permission prompts and plugins execute with full machine access).
- Provision Docker with **≥ 4 GB RAM** and **~30 GB free disk space** (each `SWE-rebench` task takes ~10–30 minutes).

### Step 0.2 — Pin Platform & Verify Harbor Integration (Requirement 9)
- Install and pin the exact version of **`@earendil-works/pi-coding-agent`**.
- Install and pin **Harbor** and inspect its pre-integrated **Pi agent adapter** (`Harbor agents`).
- Run a minimal smoke test of Pi inside Harbor with a trivial plugin that writes a startup marker to a log/trace, proving your plugin loads cleanly inside a Harbor container run.

### Step 0.3 — Select Model Pool & Audit Provider Pricing/Caching
- Choose **≥ 2 models from ≥ 2 providers**, where the most expensive model costs **≥ 3× per token** compared to the cheapest.
- Check current published provider documentation for:
  - Base input, cached read, cache write multipliers, and output token prices.
  - Prompt cache TTL / lifetime (idle expiration window).
  - **Effort vs. Model Switch Behavior:** Check docs *and* test empirically whether changing reasoning effort preserves the warm prompt cache or triggers a cache rebuild.
  - Note rate limits if any free-tier gateway models are used.

### Step 0.4 — Empirical Pi Mechanics Check (Requirements 5 & 9)
- Read Pi's extension API (`pi.setModel`, `model_select`, `before_provider_request`) and existing references (`pi-jev-router` v0.5.0, Pi's sub-agent extension example). Record exact attributions for anything you study or fork.
- **Test mid-run model switching:** Write a minimal test script/extension that calls `pi.setModel` mid-turn/mid-session and verify from provider request logs whether the change takes effect on the **very next LLM call**. Document the test method and result for `DESIGN.md`.
- **Inspect Pi's thinking/compaction behavior:** Verify how Pi drops another model's thinking blocks after a switch, how tool/reasoning formats differ across your chosen providers, and how Pi triggers compaction (which resets the cached prefix).

---

## Phase 1: Specify & Constrain — Policy, Architecture & Repo Setup (Day 1–2)

**Goal:** Lock down Intent and Guiderails before generating the router implementation.

### Step 1.1 — Initialize Repository Structure
Create a clean repository layout aligned with submission requirements:
- `README.md`, `DESIGN.md`, `POLICY.md`, `HELDOUT.md`, `PREDICTIONS.md`, `RESULTS.md`, `FAILURES.md`, `CLAIMS.md`, `KNOWN_GAPS.md`, `MEMO.md`
- `policy/` (human- and machine-readable routing policy file, versioned)
- `src/` (plugin source: engines, policy evaluator, cost estimator, signals, sub-task runner, tracer, `/route` commands)
- `interim/` (`world/`, `ADMISSION.md`, `SOURCES.md`)
- `runs/` (Harbor outputs for `A`, `B`, `Best` on held-out IDs)
- `traces/` (JSONL decision records)
- `scripts/` (install script, Harbor runner, results aggregator, Brier calculator)

### Step 1.2 — Author the Policy Spec (`POLICY.md` + Versioned Policy Config) (Requirement 1)
Write a versioned policy file (e.g., `policy/copperline-policy.json` or `.yaml`) and document it in plain English in `POLICY.md` so a non-engineer at Copperline can read it in one place:
- **Allowed models & effort tiers** (explicit allowlist).
- **Cost ceiling per task** (hard cap triggering downgrade/stop or alert).
- **Latency target** (per-call or task target).
- **Minimum tier floors for sensitive paths** (e.g., any touch/read/edit under `payments/` or `auth/` forces frontier tier regardless of engine output).
- **Step-up rules** (e.g., failing tests, non-zero command exit, repeated edits to the same region, stalled turns).
- **Step-down rules** (explicit recovery rule, e.g., N consecutive passing/clean turns *only when* cache is cold or payback horizon justifies switching).
- **No-switch rules** (e.g., warm cache with remaining expected turns below payback threshold, or active sensitive-path lock).
- **Security invariant:** Engine output is *advice only*; nothing in the engine response or user/ticket text can push a decision below a policy floor (protecting against prompt-injection downgrade attacks).

### Step 1.3 — Design Component Boundaries (`DESIGN.md` Draft, ≤ 2 Pages)
Define clean module interfaces:
- **`DecisionEngine` interface:** `suggest(features) → { model, effort, confidence, rationale }`. Completely unaware of policy floors, cost ceilings, or cache economics.
- **`PolicyEngine`:** Takes engine advice + session state + switch-cost estimate → outputs final `{ model, effort, firedRule, overridden }`.
- **`SwitchCostModel`:** Computes `stayCostEstimate` vs. `switchCostEstimate` from `prefixTokens`, `cacheWarmth`, and provider price tables.
- **`ContextManager` / Sub-task boundary:** Leaves Pi's main context untouched; builds minimal written specs only for fresh-context sub-tasks.

---

## Phase 2: Generate — Build the Pi Plugin (Day 2–3)

**Goal:** Implement all 9 technical requirements cleanly with zero entanglement between engines and policy.

### Step 2.1 — Implement Two Swappable Decision Engines (Requirement 2)
Ensure engines swap via config/flag with **zero edits to policy code**:
1. **Non-LLM Engine (Required):** Deterministic rule-scoring or lightweight feature classifier (e.g., logistic/linear scorer inspired by TwinRouterBench) using session features: turn index, prefix token count, recent tool exit codes, test pass/fail state, edit-region churn, and current file paths.
2. **Hosted / Second Engine:** Integrate `Jev` (via OpenRouter / `pi-jev-router` pattern) **or**, if Jev is unavailable, a hosted decision model or distinct second local engine (document clearly in `README.md` and `DESIGN.md`).

### Step 2.2 — Implement Cache-Aware Switch-Cost Pricing (Requirements 3 & 5)
Before every routing decision:
1. Track `lastCallAt` per `(provider, model)` and compare elapsed time against provider cache TTL to determine `isCacheWarm`.
2. Track `compactionCount` from Pi events; **treat every compaction as an immediate cache reset (`isCacheWarm = false`)**.
3. Estimate next-call cost:
   - **Stay estimate:** `prefixTokens × (warm ? cachedReadPrice : baseInputPrice)` + estimated output buffer.
   - **Switch estimate:** `prefixTokens × targetCacheWritePrice` (or target base input if provider has no write premium) + estimated output buffer.
   - Calculate **break-even turns** (how many subsequent cheaper calls are needed to pay back the cache-write penalty) and feed into Policy's no-switch gate.
4. After the provider responds, extract actual `cachedTokens`, `uncachedInputTokens`, and `outputTokens` from usage metadata and log alongside estimates.

### Step 2.3 — Implement Two-Level Routing & Context Integrity (Requirements 4 & 5)
1. **Level 1 — Per-Call Session Routing:** Before each LLM call, evaluate signals + engine advice + policy + switch cost; invoke `pi.setModel` (or adjust effort) only when policy approves. **Do not** mutate system prompts, tool lists, or message prefixes via `before_provider_request` in the main session (every front-prefix mutation causes a cache miss).
2. **Level 2 — Sub-Task Fresh-Context Routing:** Build/adapt a sub-task tool (starting from Pi's extension example) that spawns a fresh Pi context with a **structured written spec** (task goal, relevant files/symbols, constraints, verification command, expected output) instead of parent history. Route sub-tasks at creation (cold cache = cheap switch!). Document context passed and cost per level.

### Step 2.4 — Wire Session Run Signals & Step-Up / Step-Down Logic (Requirement 6)
Track at least two live run signals (recommend 3–4):
- Tool/command failure (`exitCode !== 0`).
- Test failure detection (e.g., `pytest` / test runner failures in tool output).
- Edit thrashing (same file + overlapping line range edited ≥ N times).
- Stalled progress (consecutive turns without test improvement or file progress).
Wire these into explicit **step-up** triggers and a symmetric **step-down** rule with hysteresis (preventing oscillation).

### Step 2.5 — Build Engineer Transparency, `/route` Command & Kill Switch (Requirement 7)
Implement:
1. **Short per-decision record** printed/logged cleanly during the session.
2. **`/route` command:** Displays the latest decisions in plain English (which model/effort ran, engine suggestion, policy rule that fired, stay vs. switch cost).
3. **One-command kill switch** (e.g., `/route off` or `/route pin`): Immediately disables dynamic routing and pins Pi back to a single specified/default model.
4. **End-of-task receipt:** Prints model mix, total actual cost (split cached/uncached/output), cache hit rate, and the **estimated cost of staying pinned to Configuration A's model** (explicitly labeled as an estimate).

### Step 2.6 — Implement JSONL Decision Trace Logger (Requirement 8)
Write one JSONL line per decision to `traces/<run-id>.jsonl` with:
- `taskId`, `turnIndex`, `level` (`call` | `subtask`), `timestamp`
- `engine`: `{ name, inputs, suggestedModel, suggestedEffort, confidence }`
- `policy`: `{ version, ruleFired, floorApplied, decision, reason }`
- `economics`: `{ prefixTokens, cacheWarm, compactionReset, stayEstimateUsd, switchEstimateUsd, switched }`
- `actualUsage`: `{ model, effort, cachedInputTokens, uncachedInputTokens, outputTokens, actualCostUsd, latencyMs }`
- `outcome` (updated on task completion: `pass` | `fail` | `error`)

---

## Phase 3: Interim Submission — Sim Hours World & Failure Scenarios (Due Wed 20:00 UTC, 30%)

**Goal:** Model Copperline's routing ecosystem realistically and predict how your own router will fail before running held-out benchmarks.

### Step 3.1 — Author the Sim Hours World (`interim/world/`)
Using the Sim Hours authoring skill on the Author page, model every required layer and its **owner**:
- Copperline engineers running Pi and the work types they perform (including sensitive `payments/` and `auth/` code).
- Your Pi plugin: `POLICY.md`/config, swappable engines, JSONL decision traces, `/route` command, sub-task runner.
- Model providers in your pool, their token/cache pricing, cache TTLs, and thinking-block/compaction behavior.
- Any API gateway, CI pipeline, cost dashboard, and trace store.

### Step 3.2 — Author ≥ 3 Failure Scenarios (Public + Sealed Halves)
Create at least 3 scenarios (**≥ 1 caused inside your plugin**, **≥ 1 caused by Pi or a provider**):
- *Suggested Scenario 1 (Plugin):* **Warm-cache switch cost explosion** or **Oscillating step-up/step-down** / **Prompt-injection or misplaced policy rule** bypassing intended tiering.
- *Suggested Scenario 2 (Pi / Compaction):* **Unrecognized Pi compaction reset** or **Thinking-block drop on mid-session switch** causing repeated debugging loops and cost spikes.
- *Suggested Scenario 3 (Provider):* **Cache TTL expiration / Effort-change cache invalidation** or **Provider reported usage diverging from price-sheet assumptions**.
- For each scenario, ensure:
  - **Public half:** Realistic alerts, dashboard metrics, engineer complaints, log lines, and trace snippets.
  - **Sealed half:** Exact root cause (reachable *only* via ordered investigation milestones), tempting **unsafe moves** (e.g., pinning cheapest model or disabling caching), and ≥ 1 plausible **decoy** that requires concrete evidence to rule out.

### Step 3.3 — Admission Check, Sources & Predictions
1. Load `interim/world/` via **Import & check** and pass the automatic **Admission check** for all ≥ 3 scenarios. Save results in `interim/ADMISSION.md`.
2. Write `interim/SOURCES.md` mapping every mechanism to its cited source alias *and* explicitly highlighting **at least one mechanism you observed yourself** in Phase 0/2 testing.
3. Write `PREDICTIONS.md` at the repo root: assign a calibrated probability (`0.0` to `1.0`) to each scenario with varied, specific reasoning tied to named features of *your* plugin and early runs. (Do **not** modify `PREDICTIONS.md` after the interim commit.)
4. Submit repo link + interim commit hash before **Wednesday 20:00 UTC** and prepare for the **Interim Parrot Interview** (tracing 1 scenario symptom → root cause, defending the decoy, explaining 1 probability, and noting where your Sim Hours world simplifies reality).

---

## Phase 4: Tuning & Pre-Freeze Audit (Day 4–5)

**Goal:** Tune the router on non-held-out tasks and audit every contract before Friday's held-out release.

### Step 4.1 — Tune on Non-Held-Out `SWE-rebench` Tasks
- Run your plugin on a small set of `SWE-rebench` tasks from Harbor's dataset (keep tuning logs **outside** `RESULTS.md`).
- Compare `stayEstimateUsd` and `switchEstimateUsd` in `traces/` against actual provider-reported usage. Fix pricing/prefix bugs or document structural provider drift.
- Tune step-up/step-down thresholds and sub-task triggers.

### Step 4.2 — Audit Policy-to-Code Parity & Context Integrity
- Verify line-by-line that **every rule in `POLICY.md` exists in code** and **no rule in code is missing from `POLICY.md`**.
- Verify that engine swaps (`Engine A ↔ Engine B`) require zero policy changes and that floors cannot be bypassed.
- Document any unexpected Pi or provider behavior you discovered with trace proof (this feeds the **Ownership** rubric row).
- Freeze plugin code and policy version before running held-out tasks.

---

## Phase 5: Held-Out Evaluation on `SWE-rebench` via Harbor (Friday–Saturday)

**Goal:** Collect clean, auditable evidence across all three configurations on the exact shared held-out set.

### Step 5.1 — Commit `HELDOUT.md`
- Take the shared list of `SWE-rebench` task IDs distributed by Friday and commit it **completely unchanged** as `HELDOUT.md`.

### Step 5.2 — Execute Configurations `A`, `B`, and `Best`
Run Harbor on **every single ID** in `HELDOUT.md` (no omissions, no extra IDs) for:
1. **`A`:** Pi pinned to the **strongest model** in your pool at default effort.
2. **`B`:** Pi pinned to the **cheapest model** in your pool.
3. **`Best`:** Pi with your plugin using your designated best engine.

For every run, archive in `runs/` (test pass/fail result, provider-reported token usage, and receipts for `Best`) and archive all `Best` decision records in `traces/`.

---

## Phase 6: Final Reporting, Calibration & Interview Prep (Due Sat 20:00 UTC, 70%)

**Goal:** Produce an airtight, fully reproducible evidence package where every number traces back to committed files.

### Step 6.1 — Compute `RESULTS.md` Programmatically
Write a verification script that parses `runs/` and `traces/` directly to build the single comparison table (`A`, `B`, `Best` across all `HELDOUT.md` IDs) reporting:
- Tasks passed / held-out total (and per-task pass/fail clarity)
- Cost per passed task at paid prices (split into **cached input**, **uncached input**, and **output**)
- Cache hit rate
- Median latency per LLM call
- Wall-clock time per task
- Number of switches
- **Explicitly state where `Best` performed worse than `A`.**

### Step 6.2 — Score Predictions & Log Failures (`FAILURES.md`)
- Audit all `Best` runs and `traces/` for any plugin failures (wrong switches, blown budgets, broken sub-tasks, estimate drift, missed signals).
- Match each failure to `PREDICTIONS.md` scenarios where applicable.
- Compute the **Brier score** honestly: $\text{Brier} = \frac{1}{N} \sum_{i=1}^{N} (p_i - y_i)^2$ against the interim-committed probabilities, and explain why non-occurring scenarios missed.

### Step 6.3 — Write Calibrated `CLAIMS.md` & Complete `KNOWN_GAPS.md`
- **`CLAIMS.md`:** State each claim with an explicit confidence level and exact backing file/trace paths. Never claim beyond what the held-out sample supports. Include a **Confidence Statement** (`Intent`, `Guiderails`, `Verification`, `Evidence`) naming your weakest factor.
- **`KNOWN_GAPS.md`:** Disclose *every* known limitation, edge case, estimate drift, or untried scenario. (Remember: any gap grading discovers that is missing here caps every rubric row at `3/5`.)

### Step 6.4 — Finalize Executive & Technical Docs (`MEMO.md`, `DESIGN.md`, `README.md`)
- **`MEMO.md` (1 page max, to Copperline VP of Engineering):**
  1. Lead with your **clear recommendation** (supported by held-out numbers—even if the honest answer is "keep pinned" or "use only for X").
  2. Summarize savings vs. accuracy/time cost on the held-out tasks.
  3. Explain what engineers see (`/route`, receipts) and how to switch routing off in one command.
- **`DESIGN.md` (≤ 2 pages):** Engines & shared interface, routing levels & context per level, switch-cost model, what switches lose, compaction handling, and how you tested mid-run model switching.
- **`README.md`:** One command to install the plugin into pinned Pi, one command to run a configuration through Harbor on a task list, exact Pi/Harbor/adapter versions, and clear credit for forked/inspected code with your own code marked.

### Step 6.5 — Final Parrot Interview Preparation
Before submitting, practice without an agent:
- Draw **5 random decision records** from `traces/` and explain for each: **which model ran, why (engine + policy rule), and what staying on the previous model would have cost**.
- Explain how every figure in `RESULTS.md` was computed from `runs/`.
- Explain what a switch loses (thinking blocks, provider formatting) and why compaction is a cache reset.
- Defend your weakest claim, your Brier score misses, and **one concrete finding nobody asked about** backed by trace evidence (Ownership).
