# TRP2 Week 1: Complete Project Description — *The Routed Harness*

> **TL;DR:** Build a **model-routing plugin** for the open-source **Pi** coding agent (`@earendil-works/pi-coding-agent`) that decides—call by call and sub-task by sub-task—which LLM and reasoning effort should handle the next step of work, while keeping routing **policy** strictly separate from **decision engines**, pricing **prompt-cache switch penalties** before switching, explaining every decision to engineers, and proving on **held-out `SWE-rebench` tasks** (via **Harbor**) what it saves in money and time versus what it costs in accuracy.

This document explains everything about the Week 1 challenge in full detail, synthesizing [TRP2 Week 1.md](file:///d:/TRP/TRP_2%20Week%201/TRP2%20Week%201.md), [TRP2 Curriculum_ The Gym.md](file:///d:/TRP/TRP_2%20Week%201/TRP2%20Curriculum_%20The%20Gym.md), [IMPLEMENTATION_PLAN.md](file:///d:/TRP/TRP_2%20Week%201/IMPLEMENTATION_PLAN.md), and [IMPLEMENTATION_CHECKLIST.md](file:///d:/TRP/TRP_2%20Week%201/IMPLEMENTATION_CHECKLIST.md).

---

## Table of Contents
1. [Program Context: What TRP2 ("The Gym") Expects of You](#1-program-context-what-trp2-the-gym-expects-of-you)
2. [The Business & Engineering Problem (Copperline)](#2-the-business--engineering-problem-copperline)
3. [Why Model Routing Is Harder Than It Looks](#3-why-model-routing-is-harder-than-it-looks)
4. [Scope: Model Routing vs. Harness Routing](#4-scope-model-routing-vs-harness-routing)
5. [The 9 Technical Requirements](#5-the-9-technical-requirements)
6. [Target Architecture & Repository Layout](#6-target-architecture--repository-layout)
7. [Benchmarking & Proof: SWE-rebench via Harbor](#7-benchmarking--proof-swe-rebench-via-harbor)
8. [The Two Graded Submissions, Rubrics & Parrot Interviews](#8-the-two-graded-submissions-rubrics--parrot-interviews)
9. [Phase-by-Phase Execution Roadmap (Day 1 to Day 6)](#9-phase-by-phase-execution-roadmap-day-1-to-day-6)
10. [Key Terminology & Concepts Reference](#10-key-terminology--concepts-reference)

---

## 1. Program Context: What TRP2 ("The Gym") Expects of You

Unlike traditional coding assignments that only grade whether code runs, **TRP2 trains the human, not the output**. Because AI agents can generate a plausible 80% of code in minutes, your value as an engineer sits in the remaining 20% and in your **agentic-era fitness**:

- **The Bar Is Client-Grade:** Graded against what a well-resourced US/Canadian engineering organization would accept—not "works on my laptop."
- **Honest Calibration Over Optimism:** If your router saves zero money or hurts accuracy on held-out tasks, **say so honestly**. Confident wrongness and undisclosed gaps are penalized far harder than documented limitations.
- **Zero Comprehension Debt:** You may use any AI agent/model to write your plugin, scripts, and drafts, **but** you must understand every module, trace, and number well enough to explain and defend them **without the agent** during live **Parrot interviews**. Any claim an agent wrote that you did not verify is still *your* claim.
- **Agentic Delivery Loop:** Every week follows six stages:
  $$\text{Specify} \rightarrow \text{Constrain} \rightarrow \text{Generate} \rightarrow \text{Verify} \rightarrow \text{Record} \rightarrow \text{Learn}$$
- **Code Confidence Formula:**
  $$\text{Code confidence} = \text{Intent} \times \text{Guiderails} \times \text{Verification} \times \text{Evidence}$$
  If any one of the four terms is zero (e.g., great code with no verifiable trace, or tests without clear upfront intent/policy), total confidence is zero.
- **Spec-Anchored Development (Böckeler 2025):** You explicitly declare the **spec-anchored** level—meaning `POLICY.md` and `DESIGN.md` are written *before* implementation and kept strictly synchronized 1:1 with the code as it evolves.

---

## 2. The Business & Engineering Problem (Copperline)

You are acting as part of the internal developer tooling team at **Copperline**, a 220-engineer payments company in Toronto.

- **Current State:** Copperline standardized on **Pi** (`@earendil-works/pi-coding-agent`) because it is minimal and small enough for engineers to read end-to-end. Right now, every Pi session runs on **one frontier model at default reasoning effort**.
- **The Trigger:** Copperline's AI agent bill **doubled in two quarters**.
- **The VP of Engineering's Mandate:**
  1. Build a router engineers can **read** and **switch off** in one command.
  2. Make it **transparent**: engineers must be able to see what model ran and why (never switching silently behind their backs).
  3. **Prove on realistic work** what it actually saves in cost/time and what it costs in failed tasks.
  4. **Tell the truth**: *"If the honest answer is that routing doesn't pay for us, I want that answer."*

---

## 3. Why Model Routing Is Harder Than It Looks

Most naive or commercial routers fail in real coding-agent sessions because of three traps:

### Trap 1: Switching Models Destroys the Prompt Cache
Coding agents resend the **entire conversation prefix** (system prompt, tool definitions, message history, file reads) on every single LLM turn. Providers heavily discount cached prefix reads compared to fresh input or cache writes.
- **A new model cannot read the old model's prompt cache.**
- **Concrete example (from published Dec 5, 2026 provider pricing):** Suppose a session has a **60,000-token prefix** warm on a frontier model where cache read = `0.05×` base input and cache write = `1.25×` base input:
  - **Staying** on the warm frontier model costs: $60{,}000 \times 0.05 = 3{,}000$ frontier token-equivalents.
  - **Switching** to a model that is `5×` cheaper per token requires rewriting the cache: $60{,}000 \times 1.25 \div 5 = 15{,}000$ frontier token-equivalents.
  - **Result:** Switching makes that next call **5× more expensive** than staying! It only pays back if enough cheap turns follow before the task ends or the cache expires.
- **When switching IS cheap:** Whenever the cache is **already cold**—after a cache TTL idle expiration, immediately after Pi runs **compaction**, or at the start of a **fresh-context sub-task**.
- **Also check reasoning effort:** Some commercial routers (like OpenRouter's Auto Code) prefer changing *reasoning effort* rather than changing *model*, assuming the cache stays warm. You must verify in provider docs *and* logs whether changing effort preserves or resets the cache on your chosen providers.

### Trap 2: Task Difficulty Changes Mid-Session
A ticket that looks trivial on turn 1 can hit a nasty bug and turn into a 20-turn debugging loop; a ticket that looks complex might only need one file lookup. Routers that decide **once at the start of the session** (such as `pi-jev-router` v0.5.0 or LangChain's Open SWE router) get stuck with the wrong model when the task shifts underneath them.

### Trap 3: Quality Drops Hide Inside Noise (and Prompt Injection Risks)
- Shaving 3–5% off pass rate looks invisible on small ad-hoc tests, but costs real engineering hours.
- **Literature warnings you must test against:**
  - *TwinRouterBench (2026):* A router that asked a frontier LLM to judge every step failed all 40 SWE-bench trajectories, whereas a simple logistic regression on session features matched the frontier model at under half the cost.
  - *Scrouting (2026):* Removing the router altogether performed just as well as keeping it.
  - *Jev injection report (2026):* A single injected sentence in ticket text shifted Jev's routing decision on **73.5%** of tickets—meaning task text cannot be trusted to lower safety/quality tiers.

---

## 4. Scope: Model Routing vs. Harness Routing

| Type | What It Chooses | What Stays Fixed | In Scope? |
| :--- | :--- | :--- | :--- |
| **Model Routing** | Which **model** and **reasoning effort** runs the next LLM call or sub-task | The harness (`Pi`), its tools, loop, context handling, and permissions | **YES — This is what you build** |
| **Harness Routing** | Which whole coding agent runs the task (e.g., Pi vs. Claude Code vs. Codex CLI vs. T3 Code) | Each harness has its own prompts, tools, and context footprint (HarnessTax 2026 found up to 5× cost differences across harnesses) | **NO — Out of scope** |

---

## 5. The 9 Technical Requirements

Every one of the following nine requirements is explicitly audited during grading:

### Req 1 — Strict Separation of Policy and Decision Engine
- **Decision Engine (`suggest`):** Outputs *advice only* — `{ suggestedModel, suggestedEffort, confidence, rationale }`. It knows nothing about Copperline budgets, sensitive directories, or cache math.
- **Policy (`POLICY.md` + versioned config file):** Written so a **non-engineer at Copperline** can read all rules in one place. Defines:
  - Allowed models and reasoning effort tiers.
  - Cost ceiling per task.
  - Latency target.
  - **Minimum tier floors for sensitive work** (e.g., reading/editing under `payments/` or `auth/` forces frontier tier).
  - Explicit **step-up**, **step-down**, and **no-switch** rules.
- **Security Invariant:** Nothing in the engine's suggestion *or* in user/ticket text can ever push the final model below a policy floor (neutralizing prompt-injection downgrade attacks).

### Req 2 — At Least Two Swappable Decision Engines
- Must swap via configuration/flag with **zero edits to policy code**.
- **Engine 1 (Required — Non-LLM):** Uses **no LLM at all**—deterministic rules, session features (turn count, prefix size, tool errors, file paths, edit churn), or a small trained classifier (e.g., logistic regression).
- **Engine 2 (Hosted / Second Engine):** Can call a hosted router/decision model such as **Jev** (via OpenRouter / `pi-jev-router` pattern), or—if Jev is unavailable—another documented hosted decision model or distinct local engine (documented clearly; not penalized).

### Req 3 — Pre-Switch Cost Pricing & Cache Tracking
Before *every* potential model switch:
1. Track prefix token count (`prefixTokens`), timestamp of last call (`lastCallAt`) vs. provider cache TTL, and Pi `compactionCount`.
2. Compute and log **`stayEstimate`** (next-call cost if staying, accounting for warm cache read vs. cold base input) and **`switchEstimate`** (next-call cost on target model, including cache-write premium / cold rebuild).
3. After the LLM call returns, extract and log **provider-reported** `cachedInputTokens`, `uncachedInputTokens`, and `outputTokens` so your estimates can be empirically audited against reality.

### Req 4 — Two Levels of Routing
1. **Level 1 (Per-Call Session Routing):** Decides before each LLM call within the active Pi session (`pi.setModel` / effort selection).
2. **Level 2 (Sub-Task Fresh-Context Routing):** Pi has no built-in sub-agents (though it ships an extension example). Build/adapt a sub-task mechanism that spawns a **fresh Pi context** given a **concise written spec** (task goal, relevant files/symbols, constraints, acceptance criteria/verification command) instead of dumping the full parent conversation history. Because a sub-task starts with a cold cache, switching to a cheaper or specialized model here avoids warm-cache penalties.
- You must document **what exact context** each level receives and **what each level costs**.

### Req 5 — Context Integrity & Compaction Awareness
- **Know what switching loses:** Pi **drops another model's thinking blocks** after a mid-session model switch, and providers differ in tool-call and reasoning formats.
- **Treat Pi compaction as a cache reset:** Whenever Pi compacts the conversation history, the prefix changes completely—your cache tracker must immediately reset warmth to `false` (cold).
- **Don't break prefixes in the main loop:** Pi's `before_provider_request` hook lets plugins rewrite outgoing requests, *but* modifying any byte near the front of the prompt/tools/history causes an instant cache miss. Assemble context **only** when creating a fresh sub-task spec; leave Pi's main context untouched.

### Req 6 — Live Session Signals (Step-Up & Step-Down)
- Capture **at least two** live signals from the running session (recommended 3–4):
  - Failed shell/tool command (`exitCode !== 0`).
  - Failing tests detected in output.
  - Edit thrashing (repeated edits to the same file/line region).
  - Stalled progress (consecutive turns without test or file progress).
- Wire signals into explicit **step-up** rules (e.g., escalate tier on failure/stall) and explicit **step-down** rules with **hysteresis** (e.g., require *N* clean turns *and* favorable cache/payback economics so the router doesn't oscillate every turn).

### Req 7 — Engineer Visibility, `/route` Command & Kill Switch
Engineers must never feel the router is a black box:
1. **Per-decision record:** Short, readable summary logged/shown per decision.
2. **`/route` command:** Explains the latest decisions in plain English (model chosen, engine advice, policy rule fired, stay vs. switch cost).
3. **End-of-task receipt:** Printed at the end of every task showing:
   - Model mix used
   - Actual total cost (and breakdown)
   - Cache hit rate
   - **Estimated cost if pinned to Config A's frontier model** (explicitly labeled as an *estimate*)
4. **One-command kill switch:** Immediately disables dynamic routing and pins Pi back to a single specified model.

### Req 8 — JSONL Decision Trace Logger
Every routing decision writes **one JSONL line** to `traces/` containing:
- Task ID, turn index, level (`call` or `subtask`), timestamp
- Engine inputs and output (`suggestedModel`, `suggestedEffort`, `confidence`)
- Policy version, rule fired, floor applied, final decision
- Stay estimate vs. switch estimate, cache warmth, compaction reset flag, whether switched
- Actual provider-reported usage (cached input, uncached input, output tokens, cost, latency)
- Final task outcome (`pass` / `fail` / `error`)

This allows offline replay/auditing of policy changes against past runs.

### Req 9 — Pinned, Containerized & Empirically Tested Platform
- **Docker Security Isolation (Critical):** Pi has **no permission prompts by design**, and plugins run with full machine access. Run Pi **strictly inside a Docker container** with **zero personal API keys, SSH keys, or host credentials** mounted. Budget **≥ 4 GB RAM** and **~30 GB free disk**.
- **Exact Versions:** Record exact `@earendil-works/pi-coding-agent` version, **Harbor** version, and Harbor's **Pi agent adapter** name.
- **Empirical Switch Test:** Write a small test and verify from provider logs whether calling `pi.setModel` mid-run takes effect on the **very next LLM call**, and document your test method in `DESIGN.md`.
- **Harbor Load Proof:** Capture a trace from a Harbor run proving your plugin actually loaded inside the container.
- **Attribution:** You may study/fork `pi-jev-router` (v0.5.0) or other open routers, provided you inspect packages before installing, credit them in `README.md`, and mark which parts are yours.

---

## 6. Target Architecture & Repository Layout

### Clean Module Boundaries
```
  Session Signals & Context (Prefix size, cache age, compaction, exit codes, paths)
                 │
                 ▼
       ┌───────────────────┐
       │  DecisionEngine   │  ← Swappable via config (Non-LLM engine ↔ Jev/2nd engine)
       │  suggest(features)│    Outputs advice ONLY; blind to floors & budgets
       └─────────┬─────────┘
                 │  { suggestedModel, suggestedEffort, confidence }
                 ▼
       ┌───────────────────┐      ┌─────────────────────┐
       │  SwitchCostModel  │ ───► │    PolicyEngine     │  ← Enforces POLICY.md 1:1
       │  stay vs. switch  │      │  (Floors, Caps,     │    (Non-bypassable floors,
       │  & break-even     │      │   Step-up/down,     │     No-switch cache gate)
       └───────────────────┘      │   Kill Switch)      │
                                  └──────────┬──────────┘
                                             │  Final { model, effort, ruleFired }
                 ┌───────────────────────────┴───────────────────────────┐
                 ▼                                                       ▼
      Level 1: pi.setModel()                                  Level 2: Sub-Task Runner
      (No prefix mutation!)                                   (Fresh context + written spec)
                 │                                                       │
                 └───────────────────────────┬───────────────────────────┘
                                             ▼
                      JSONL Trace Logger (traces/) + /route + Task Receipt
```

### Expected Repository Files
| Path | Purpose |
| :--- | :--- |
| `README.md` | 1-command plugin install, 1-command Harbor run, pinned Pi/Harbor/adapter versions, attributions |
| `POLICY.md` + `policy/` | Versioned policy config + plain-English spec readable by a non-engineer |
| `DESIGN.md` | ≤ 2 pages: engines & interface, routing levels & contexts, switch-cost model, switch losses, compaction handling, mid-run switch test |
| `src/` | Plugin implementation (engines, policy engine, switch-cost model, signals, sub-task runner, tracer, `/route` + kill switch) |
| `scripts/` | Install script, Harbor batch runner, `RESULTS.md` aggregator, Brier score script |
| `interim/world/` | Sim Hours world & ≥ 3 scenario files (Interim submission) |
| `interim/ADMISSION.md` | Automatic Admission check results for every scenario |
| `interim/SOURCES.md` | Mechanism-to-source mapping, highlighting ≥ 1 mechanism observed in your own runs |
| `PREDICTIONS.md` | Root-level calibrated probabilities (`0..1`) for each scenario, **frozen at Interim commit** |
| `HELDOUT.md` | Shared Friday list of `SWE-rebench` task IDs, committed **completely unchanged** |
| `runs/` | Raw Harbor outputs (pass/fail, provider usage, receipts) for `A`, `B`, `Best` on all `HELDOUT.md` IDs |
| `traces/` | JSONL decision records for every `Best` run |
| `RESULTS.md` | Programmatically computed comparison table (`A`, `B`, `Best`) on `HELDOUT.md` IDs only |
| `FAILURES.md` | Every plugin failure seen in runs, matched to `PREDICTIONS.md` + honest **Brier score** |
| `CLAIMS.md` | Claims backed by exact file/trace paths + calibrated confidence + `Intent × Guiderails × Verification × Evidence` Confidence Statement |
| `KNOWN_GAPS.md` | Complete disclosure of every known limitation, edge case, drift, or untested path |
| `MEMO.md` | ≤ 1 page executive memo to Copperline's VP of Engineering |

---

## 7. Benchmarking & Proof: SWE-rebench via Harbor

### Why `SWE-rebench` (and NOT `SWE-bench Verified`)
- **SWE-bench Verified** was retired by OpenAI in February 2026 due to training-data contamination and flawed tests.
- **SWE-rebench** collects fresh GitHub issues every month and evaluates each attempt in a clean Docker container against the repository's own test suite, minimizing contamination.
- **Harbor** natively integrates Pi as a pre-integrated agent adapter (`Harbor agents`). Each task takes ~10–30 minutes in Docker.

### Model Pool Rule
- At least **2 models** from at least **2 different providers**.
- The most expensive model must cost **at least 3× per token** compared to the cheapest model.
- Free tiers are permitted if documented, though rate limits can be tight.

### Tuning vs. Held-Out Evaluation
- **Thursday–Friday (Tuning):** Run and tune on any `SWE-rebench` tasks *not* in the held-out set. Keep tuning logs **strictly out of `RESULTS.md`**. Freeze code and policy before running held-out tasks.
- **Friday–Saturday (Held-Out):** Program team releases the shared `HELDOUT.md` task ID list. Run **100% of those IDs** (no omissions, no additions) across three configurations:
  1. **Config `A`:** Pi pinned to the **strongest model** in your pool at default effort (Copperline's current baseline).
  2. **Config `B`:** Pi pinned to the **cheapest model** in your pool.
  3. **Config `Best`:** Pi running your frozen plugin with your named best engine.

### Required Metrics in `RESULTS.md`
For **each** of `A`, `B`, and `Best` across all `HELDOUT.md` IDs:
- **Tasks passed / held-out total**
- **Cost per passed task** at paid prices, split into **cached input**, **uncached input**, and **output**
- **Cache hit rate**
- **Median latency per LLM call**
- **Wall-clock time per task**
- **Number of switches**
- **Explicit statement of where `Best` performed worse than `A`**

---

## 8. The Two Graded Submissions, Rubrics & Parrot Interviews

### Submission 1: Interim — *A World Where Routing Fails* (Due Wednesday 20:00 UTC · **30%**)
Before running held-out benchmarks, you build a **Sim Hours** world modeling Copperline's routing ecosystem and predict how your own router will break.

- **What you build:**
  1. **`interim/world/`:** Models Copperline engineers, work types (including `payments/`/`auth/`), Pi, your plugin (`POLICY.md`, engines, traces, `/route`), providers (prices, cache TTLs, compaction/thinking-block behavior), any gateway, CI, cost dashboard, traces, and **explicit owners** for every layer.
  2. **≥ 3 Failure Scenarios:** At least **1 caused inside your plugin** and at least **1 caused by Pi or a provider**. Each has:
     - **Public half:** Symptoms responders see first (alerts, dashboard metrics, engineer complaint, logs, traces).
     - **Sealed half:** Root cause reachable *only* through ordered investigation milestones, tempting **unsafe moves**, and **≥ 1 plausible decoy** requiring concrete evidence to rule out.
  3. **`interim/ADMISSION.md`:** Results from loading via *Import & check* and passing the automatic **Admission check** (played by a baseline agent).
  4. **`interim/SOURCES.md`:** Cites every mechanism by source alias, with **≥ 1 mechanism directly observed** in your own Phase 0/2 runs.
  5. **`PREDICTIONS.md` (at repo root):** Calibrated probability (`0.0–1.0`) for each scenario occurring in your own runs this week, tied to named features of your plugin. **Must not be edited after the Wednesday commit.**

- **Interim Gate & Rubric:**
  - *Hard Gate:* Un-admitted scenarios score **0**; fewer than 3 admitted scenarios caps every row at **3/5**.
  - *Weights:* Realism (**35%**), Sealed half (**25%**), Predictions (**15%**), Interview (**25%**).
  - *Interim Parrot Interview:* Trace 1 scenario from symptom → root cause, defend its decoy, explain 1 probability, and explain where your Sim Hours world simplifies reality.

### Submission 2: Final — *Codebase, Evaluation & Calibration* (Due Saturday 20:00 UTC · **70%**)
- **Hard Gates & Caps (Critical!):**
  - Any number in `RESULTS.md` / `MEMO.md` / `CLAIMS.md` with no backing file in `runs/` or `traces/` scores **0**; **fabricated numbers disqualify the submission**.
  - `RESULTS.md` missing any `HELDOUT.md` ID, missing `A`/`B`/`Best`, or reporting non-held-out tasks scores **1/5** on Results integrity.
  - **Undisclosed-Gap Cap:** Any gap grading discovers that is not disclosed in `KNOWN_GAPS.md` **caps every rubric row at 3/5**.
  - If your Parrot interview contradicts your code/traces, the row takes the **lower score**; code you cannot explain scores **1/5**.

- **Final Rubric Weights:**
  - **Results integrity (20%):** `RESULTS.md` matches `HELDOUT.md` and `runs/` row-for-row; reports all metrics; states plainly where `Best` did worse than `A`.
  - **Switch economics (15%):** Pre-switch estimates logged and reconciled against provider-reported tokens; you can explain with numbers when a switch pays.
  - **Policy and engines (15%):** Two engines swap cleanly with zero policy edits; non-bypassable floors; 1:1 parity between `POLICY.md` and code.
  - **Calibrated claims (15%):** Every claim in `CLAIMS.md` holds at its stated confidence and never reaches beyond held-out evidence.
  - **Context integrity (10%):** No prefix mutation outside sub-tasks; compaction treated as cache reset; you explain what a switch loses (thinking blocks, formats) with trace proof.
  - **Failure prediction (10%):** Honest Brier score ($\text{Brier} = \frac{1}{N} \sum_{i=1}^N (p_i - y_i)^2$) comparing frozen `PREDICTIONS.md` against `FAILURES.md`, with misses explained.
  - **Explanation (10%):** Clear 1-page `MEMO.md` leading with a data-backed recommendation, clear `/route` & receipts, and all 5 drawn JSONL decisions explained in the interview.
  - **Ownership (5%):** At least one unrequested empirical finding (e.g., provider or Pi behavior differing from docs) backed by trace evidence.

- **Final Parrot Interview:**
  - Parrot draws **5 decision records** from your `Best` traces; for each, explain **which model ran, why (engine + policy rule), and what staying would have cost**.
  - Explain how `RESULTS.md` numbers were computed from `runs/`, what switches lose, why compaction resets cache, your weakest claim, your Brier score misses, and your Ownership finding.

---

## 9. Phase-by-Phase Execution Roadmap (Day 1 to Day 6)

| Phase | Timing | Goal & Key Exit Gate |
| :--- | :--- | :--- |
| **Phase 0: Environment & Empirical Checks** | Day 1 | Provision isolated Docker (≥ 4 GB RAM, ~30 GB disk, no personal keys). Pin Pi, Harbor, and Pi adapter; prove plugin loads in Harbor smoke test. Pick ≥ 2 models across ≥ 2 providers (≥ 3× price spread), audit cache pricing/TTLs/effort behavior, and empirically verify mid-run `pi.setModel` timing + compaction/thinking-block drops. |
| **Phase 1: Specify & Constrain** | Day 1–2 | Initialize repo folders. Declare `spec-anchored` level. Write `POLICY.md` + versioned policy config (floors, ceilings, latency, step-up/down, no-switch, non-bypassable floor invariant) and `DESIGN.md` draft (≤ 2 pages) before coding router logic. |
| **Phase 2: Build the Pi Plugin (MVP)** | Day 2–3 | Implement 2 swappable engines (≥ 1 non-LLM), pre-switch cache/cost estimator, Level 1 per-call + Level 2 fresh-context sub-task routing, ≥ 2 live run signals with hysteresis, `/route`, receipt, 1-command kill switch, and JSONL trace logger. *(Finish MVP before Phase 3 so your Sim Hours world reflects your real plugin.)* |
| **Phase 3: Interim Submission** | Wed (Due **20:00 UTC**) | Build `interim/world/` and ≥ 3 scenarios (Public + Sealed halves), pass Admission check (`ADMISSION.md`), cite sources + self-observed mechanism (`SOURCES.md`), freeze `PREDICTIONS.md`, submit commit, and complete Interim Parrot Interview. |
| **Phase 4: Tune & Pre-Freeze Audit** | Day 4–5 | Tune thresholds on non-held-out `SWE-rebench` tasks; reconcile estimate vs. actual token drift; run 1:1 `POLICY.md`-to-code audit; document ≥ 1 Ownership finding; **freeze code and policy**. |
| **Phase 5: Held-Out Evaluation** | Fri–Sat | Commit Friday's shared `HELDOUT.md` unchanged. Run `A`, `B`, and `Best` on 100% of `HELDOUT.md` IDs via Harbor; archive all outputs in `runs/` and decision records in `traces/`. |
| **Phase 6: Final Reporting & Submission** | Sat (Due **20:00 UTC**) | Compute `RESULTS.md` programmatically from `runs/`/`traces/`; score `FAILURES.md` + Brier score; write `CLAIMS.md`, `KNOWN_GAPS.md`, `MEMO.md` (≤ 1 page), `DESIGN.md` (≤ 2 pages), `README.md`; verify zero undisclosed gaps; submit final commit and complete Final Parrot Interview. |

---

## 10. Key Terminology & Concepts Reference

- **Prompt Cache Warmth & TTL:** Providers cache the static prefix of a prompt for a short idle window (TTL). Warm reads cost a small fraction (e.g., `0.05×–0.1×`); writing a new cache on a different model can carry a write premium (e.g., `1.25×`). Compaction rewrites history, immediately making the cache cold.
- **Hysteresis (Step-Up / Step-Down):** Requiring stronger evidence to step *down* (e.g., *N* consecutive passing turns + cold cache or clear payback) than to step *up* (e.g., immediate test/tool failure) so the router does not ping-pong between models every turn.
- **Back Pressure (Huntley 2025 / Osmani 2026):** Automated checks (`exitCode`, test suites, policy rules) that reject bad agent output without needing a human to read every line; you only grant as much autonomy as you can cheaply and reliably verify.
- **Holdout Scenario / Held-Out Tasks (McCarthy 2026):** Tests kept unseen during building/tuning to prevent *specification gaming* (reward hacking on visible tests).
- **Brier Score (Brier 1950):** Measures probabilistic calibration across $N$ predicted scenarios:
  $$\text{Brier} = \frac{1}{N} \sum_{i=1}^{N} (p_i - y_i)^2$$
  where $p_i \in [0, 1]$ is your interim predicted probability and $y_i \in \{0, 1\}$ is whether the failure actually occurred in your runs. **Lower is better** (0.0 = perfect prediction; 0.25 = guessing 50% on everything).
- **Comprehension Debt (Gorman 2025 / Osmani 2026):** The gap between how much code an agent generated in your repo and how much *you* genuinely understand without asking the agent. Tested directly in the Parrot interviews.
