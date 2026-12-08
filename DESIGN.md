# Design Document: Copperline Pi Model Router (`DESIGN.md`)

**Spec Level:** `spec-anchored` (Böckeler 2025) — kept synchronized 1:1 with [POLICY.md](file:///d:/TRP/TRP_2%20Week%201/POLICY.md), [policy/copperline-policy.json](file:///d:/TRP/TRP_2%20Week%201/policy/copperline-policy.json), and `src/`.  
**Pinned Platform:** `@earendil-works/pi-coding-agent@1.8.0`, `harbor==0.28.0`, Harbor adapter `pi` (`harbor.agents.installed.pi:Pi`).  
**Attributions:** Inspired by Pi's `examples/extensions/subagent/` (fresh-context subprocess delegation) and `examples/extensions/jev-router.ts` / `pi-jev-router@0.5.0` (MIT; classifier + phased routing patterns). All policy, switch-cost, signal, trace, and Level 1/2 integration code in `src/` is original.

---

## 1. Module Boundaries & Interfaces

The router separates **advice** (`DecisionEngine`), **economics** (`SwitchCostModel`), **governance** (`PolicyEngine`), **context isolation** (`ContextManager`), and **auditability** (`TraceLogger`).

```text
Live Signals (turn_end, tool_execution_end, session_compact)
   │
   ▼
SignalTracker ──► DecisionEngine.suggest(features) ──► EngineAdvice { model, effort, confidence }
                       (swappable via config; zero policy/budget awareness)
   │
   ▼
SwitchCostModel.estimate(state, candidate) ──► { stayEstimateUsd, switchEstimateUsd, breakEvenTurns }
   │
   ▼
PolicyEngine.evaluate(advice, state, switchCost) ──► FinalDecision { model, effort, ruleFired, overridden }
   │                                                      (enforces floors, TPM caps, ceilings, hysteresis)
   ├── Level 1 (per-call): pi.setModel() + pi.setThinkingLevel()  [NO prefix mutation!]
   └── Level 2 (sub-task): SubtaskRunner spawns fresh `pi` with written spec
```

### Core TypeScript Contracts (`src/types.ts`)
- **`DecisionEngine`:** `suggest(features: SessionFeatures): Promise<EngineAdvice>`
  - **Engine A (`rule-scorer`, non-LLM):** Deterministic weighted feature scorer over `turnIndex`, `prefixTokens`, `consecutiveFailures`, `editThrashCount`, `stalledTurns`, and `sensitivePathTouched`. Zero external calls or latency overhead.
  - **Engine B (`llm-classifier`, hosted):** Calls a lightweight classifier model (`groq/openai/gpt-oss-20b`, or Jev via `vercel-ai-gateway` when verified) with a truncated prompt/state summary (`<= 2,000` chars) to classify complexity (`routine` / `standard` / `complex`). Swaps via `policy.routing.activeEngine` or `/route engine <name>` with **zero edits to `PolicyEngine`**.
- **`SwitchCostModel`:** Tracks `lastCallAt` per `(provider, model)` vs. provider TTL, `prefixTokens`, `cacheWarm`, and `compactionCount`. Computes pre-switch estimates before every decision and reconciles against provider-reported `usage` (`input`, `cacheRead`, `cacheWrite`, `output`) after `message_end`.
- **`PolicyEngine`:** Pure deterministic evaluator implementing Rules `P0–P8` of [POLICY.md](file:///d:/TRP/TRP_2%20Week%201/POLICY.md) in strict precedence order. Engine advice can never push a decision below an active floor.
- **`SignalTracker`:** Observes `tool_execution_end`, `turn_end`, `before_agent_start`, and `session_compact` to maintain `consecutiveFailures`, `cleanTurnsStreak`, `editThrashCount` (same file within `±15` lines), `stalledTurns`, `sensitivePathLock`, and `compactionCount`.
- **`ContextManager` / `SubtaskRunner`:** Leaves Pi's main session context untouched; for Level 2 sub-tasks only, builds a concise `SubtaskSpec` (`{ goal, relevantFiles, constraints, verificationCommand, expectedOutput }`) and runs an isolated child `pi` session.
- **`TraceLogger` & Engineer UI:** Appends one JSONL record per decision to `traces/`, maintains human-readable history for `/route`, prints end-of-task receipts (with Config A counterfactual estimate clearly labeled as an estimate), and handles `/route off` / `/route pin`.

---

## 2. Two-Level Routing & Context Boundaries

| Level | Trigger Point | Exact Context Received | Typical Prefix & Switch Economics |
| :--- | :--- | :--- | :--- |
| **Level 1 (Per-Call)** | Before Turn 1 (`before_agent_start`) and between turns (`turn_end`) | Pi's full native session context (system prompt + tools + message tree). **Never modified** by the plugin. | `1k–100k+` tokens. Warm-cache switches pay a full cache-miss rebuild; blocked unless `breakEvenTurns <= 3` or cache is already cold. |
| **Level 2 (Sub-Task)** | Tool call `routed_subtask` invoked by parent agent | **Fresh Pi process** (`pi -p --no-session`) given **only** a structured written spec: `{ goal, relevantFiles, constraints, verificationCommand, expectedOutput }`. Zero parent transcript. | `1k–3.5k` tokens. Cache starts **cold**, so dispatching to `groq/openai/gpt-oss-20b` (`$0.17/$0.36` per 1M) avoids both warm-cache penalties and Groq's `8,000 TPM` ceiling. |

**Prefix Integrity Rule:** The plugin uses `before_provider_request` **strictly read-only** (for telemetry logging and payload inspection). It never edits system prompts, tool schemas, or front-prefix messages in Level 1.

---

## 3. Switch-Cost Model, Switch Losses & Compaction

### Pre-Switch Cost Math
Let `P` = current `prefixTokens` and `O` = assumed output tokens per turn (`350` default, or rolling session median):
- **Stay Cost (`stayEstimateUsd`):**
  $$\text{stay} = P \times \text{warm} ? \text{cur.cacheRead} : \text{cur.input} + O \times \text{cur.output}$$
  *(Warmth requires `now - lastCallAt <= cur.ttlSec`, `P >= cur.minCacheTokens`, `!compactionReset`, and no effort change if `cur.effortChangeResetsCache`.)*
- **Switch Cost (`switchEstimateUsd`):**
  $$\text{switch} = P \times (\text{target.cacheWrite} > 0 ? \text{target.cacheWrite} : \text{target.input}) + O \times \text{target.output}$$
- **Break-Even Turns (`breakEvenTurns`):** If a cheaper target's steady-state warm turn cost `targetWarmTurn < stayWarmTurn`, $\text{breakEvenTurns} = \lceil (\text{switch} - \text{stay}) / (\text{stayWarmTurn} - \text{targetWarmTurn}) \rceil$. Warm step-downs are rejected if `breakEvenTurns > 3`.

### What a Switch Loses (Empirically Verified in Phase 0)
1. **Thinking Blocks & `thought_signature` Stripped:** In our Phase 0 cross-provider probe (`groq/openai/gpt-oss-20b` → `google/gemini-3.5-flash-lite`), Pi stripped Groq's `thinking` block (`thinkingSignature: "reasoning"`) from `contents` and translated tool schemas. The switch was made *after* a tool call, and Gemini rejected the next request with `400 INVALID_ARGUMENT: Function call is missing a thought_signature in functionCall parts`; retries after Pi re-established the signature succeeded. `PolicyEngine` enforces `P4b` to prevent switching into `google/*` once tool calls exist in history.
2. **Prompt Cache Invalidated Across Models & Effort Changes:** A target model cannot read another model's KV cache. Furthermore, on `google/gemini-3.5-flash-lite`, changing `thinkingLevel` (`medium` → `high`) dropped `cacheRead` from `4,098` to `0` on the next call (`input 6,906` billed uncached). During the same probe run, `google/gemini-4-hydrogen` returned `503 UNAVAILABLE`, so no hydrogen cache number is claimed.

### Compaction Handling
Pi auto-compacts when `contextTokens > contextWindow - reserveTokens` (`16,384` default), keeping `keepRecentTokens` (`20,000` default) and replacing older spans with a structured summary (`CompactionEntry` + `firstKeptEntryId`). Because the serialized prefix changes completely, the plugin subscribes to `session_compact`, increments `compactionCount`, and **immediately sets `isCacheWarm = false`** for all models—turning the post-compaction turn into a zero-penalty switch window.

---

## 4. Empirical Verification of Mid-Run Model Switching (Phase 0)

To verify that mid-run routing takes effect immediately in `@earendil-works/pi-coding-agent@1.8.0`:
- **Method:** Loaded a probe extension (`switch-probe.ts`) inside `pi-sandbox:1.8.0` running `pi -p --no-session --provider groq --model openai/gpt-oss-20b` on a multi-step tool task. Inside `turn_end` after Turn 0 (`stopReason: "toolUse"`), the probe called `await pi.setModel(gpt-oss-120b)` and logged `model_select` and every `before_provider_request` payload.
- **Observed Result:** `pi.setModel()` returned `true`, emitted `model_select` (`gpt-oss-20b -> gpt-oss-120b`), and the **very next `before_provider_request` (Turn 1)** dispatched `payload.model = "openai/gpt-oss-120b"` within the same agent loop. Calling `pi.setThinkingLevel("high")` after Turn 1 similarly took effect on Turn 2 (`reasoning_effort: "high"`).
- **Harbor Integration Proof:** Subclassed `harbor.agents.installed.pi:Pi` (`SmokePi`) to inject a trivial extension through Pi's config directory and add `--extension`. Harbor `0.28.0` executed the container task cleanly (`1/1`, reward `1.0`, 51 s, `$0.00040489`) and collected an 8-event `plugin-smoke-trace.jsonl` plus `result.json` in `runs/phase0/smoke-check__phase0-final/`. The actual router plugin also loads under Pi `1.8.0` (`runs/phase0/router-plugin-load.console.jsonl`).
