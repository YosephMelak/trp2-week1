# Design Document: Copperline Pi Model Router (`DESIGN.md`)

**Spec Level:** `spec-anchored` (Böckeler 2025) — kept synchronized with [POLICY.md](file:///d:/TRP/TRP_2%20Week%201/POLICY.md), [policy/copperline-policy.json](file:///d:/TRP/TRP_2%20Week%201/policy/copperline-policy.json), and `src/`. Known parity gaps: [KNOWN_GAPS.md](file:///d:/TRP/TRP_2%20Week%201/KNOWN_GAPS.md).<br>
**Pinned Platform:** `@earendil-works/pi-coding-agent@1.8.0`, `harbor==0.28.0`, Harbor adapter `pi` (`harbor.agents.installed.pi:Pi`).<br>
**Attributions:** Pi's `examples/extensions/subagent/` (fresh-context delegation) and `examples/extensions/jev-router.ts` / `pi-jev-router@0.5.0` (MIT) informed the design. All policy, switch-cost, signal, trace, and Level 1/2 code in `src/` is original.

---

## 1. Module Boundaries & Contracts

The router separates **advice** (`DecisionEngine`), **economics** (`SwitchCostModel`), **governance** (`PolicyEngine`), **context isolation** (`ContextManager`), **signals** (`SignalTracker`), and **audit** (`TraceLogger`). The JSON policy is the runtime source of numeric thresholds; `POLICY.md` explains the same values; `src/` reads the JSON.

```text
Signals ─► DecisionEngine.suggest(features) ─► EngineAdvice { suggestedModel, suggestedEffort, confidence, rationale }
              (swappable via config; blind to policy, budgets, cache economics)
   │
   ▼
SwitchCostModel.estimate(state, candidate) ─► { stayEstimateUsd, switchEstimateUsd, breakEvenTurns, cacheWarm }
   │
   ▼
PolicyEngine.evaluate({ advice, signals, estimateForTarget }) ─► PolicyDecision { finalModel, finalEffort, ruleFired, floorApplied, overridden, economics }
   │
   ├── Level 1 (per-call): pi.setModel() + pi.setThinkingLevel()  [no prefix mutation]
   └── Level 2 (sub-task): SubtaskRunner spawns fresh `pi` with a written spec
```

| Boundary | Contract |
| :--- | :--- |
| **`DecisionEngine`** | `suggest(features: SessionFeatures): Promise<EngineAdvice>`; `EngineAdvice = { suggestedModel, suggestedEffort, confidence, rationale }`. Engine A `rule-scorer` is deterministic and non-LLM. Engine B `llm-classifier` is hosted and swaps via `routing.activeEngine` or `/route engine <name>`. It must not read floors, budgets, cache prices, or policy. |
| **`SwitchCostModel`** | `estimate(currentModel, currentEffort, targetModel, targetEffort, prefixTokens, nowMs) → SwitchCostEstimate`. Tracks `lastCallAt` vs. provider TTL, `prefixTokens`, `cacheWarm`, and `compactionCount`; never chooses a model. |
| **`PolicyEngine`** | `evaluate({ advice, signals, currentModel, currentEffort, killSwitchActive, pinnedModelOverride, estimateForTarget }) → PolicyDecision`. Implements `P0–P8` in precedence order and treats engine advice as advice only. |
| **`SignalTracker`** | Observes `tool_execution_end`, `turn_end`, `before_agent_start`, `session_compact`; maintains failures, clean streak, edit-thrash window (`±15` lines), stalls, sensitive lock, compaction count. Never edits Pi's prompt. |
| **`ContextManager` / `SubtaskRunner`** | Builds a `SubtaskSpec` (`goal`, `relevantFiles`, `constraints`, `verificationCommand`, `expectedOutput`) and runs an isolated child `pi` for Level 2 only. Never dumps parent history or mutates the Level 1 prefix. |
| **`TraceLogger` / `/route`** | One JSONL record per decision; plain-English history; receipt; `/route off` and `/route pin`. Does not decide routing. |

**Engine swap:** changing `routing.activeEngine` changes advice only; `PolicyEngine`, floors, budgets, and cache economics are untouched. Engine confidence is advisory; only `PolicyEngine` binds.

---

## 2. Two Levels of Routing & Context Boundaries

| Level | Context received | Typical cost (input + assumed 350 output) |
| :--- | :--- | :--- |
| **Level 1 (per-call)** | Pi's full native session context (system prompt + tools + message tree), never modified by the plugin. Triggered at `before_agent_start` and `turn_end`. | At `60,000` prefix: Tier 3 warm ≈ `$0.0122`; cold ≈ `$0.0932`. Warm-cache switches pay a full rebuild and are blocked unless `breakEvenTurns <= 3` or the cache is already cold. |
| **Level 2 (sub-task)** | A **fresh** `pi -p --no-session --extension <router>` process given only the written `SubtaskSpec`; zero parent transcript. The child loads this extension and `COPPERLINE_POLICY_PATH`, so it enforces floors itself. | At `3,000` prefix: Groq ≈ `$0.00064`; Gemini Flash-Lite ≈ `$0.0018`. Cache starts cold, so there is no warm-cache penalty. |

**Prefix integrity:** `before_provider_request` is used strictly read-only for telemetry. The plugin never edits system prompts, tool schemas, or front-prefix messages at Level 1. A sub-task spec is the only context the plugin assembles.

---

## 3. Switch-Cost Model, Switch Losses & Compaction

Let `P` = `prefixTokens`, `O` = expected output tokens (`350` default or rolling median), and rates be USD per 1M tokens.

- **Stay:** `stay = P × (cacheWarm ? cur.cacheRead : cur.input) / 1M + O × cur.output / 1M`
- **Switch:** `switch = P × (target.cacheWrite > 0 ? target.cacheWrite : target.input) / 1M + O × target.output / 1M`
- **Warmth:** `now - lastCallAt <= cur.ttlSec`, `P >= cur.cache.minTokens`, `!compactionReset`, and no effort change when `cur.effortChangeResetsCache`.
- **Break-even:** if `switch <= stay`, `breakEvenTurns = 1`; otherwise, if `targetWarmTurn < stayWarmTurn`, `breakEvenTurns = ceil((switch - stay) / (stayWarmTurn - targetWarmTurn)) + 1`; otherwise `null`. `stayWarmTurn` and `targetWarmTurn` are the steady-state per-turn costs at each model’s cache-read rate (or input rate below its cache minimum). Warm step-downs are rejected when `breakEvenTurns > 3`.
- **Cache-write assumption:** implicit Google/Groq caches have `cacheWrite = 0`; a cold rebuild is billed at the target’s base input rate. A provider that bills an explicit write premium sets `cacheWrite` in the JSON.

**What a switch loses (Phase 0):**

1. **Thinking blocks / `thought_signature`:** in the `groq/openai/gpt-oss-20b` → `google/gemini-3.5-flash-lite` probe, Pi stripped Groq’s thinking block and translated tool schemas. Because the switch happened after a tool call, Gemini rejected the next request with `400 INVALID_ARGUMENT: Function call is missing a thought_signature in functionCall parts`; retries after Pi re-established the signature succeeded. `P4b` blocks switching into `google/*` once tool calls exist, but must never lower a `P0`/`P3`/`P5` floor; if no non-Google model satisfies the floor, policy holds only when the current model already meets it, otherwise rejects with `NO_FLOOR_COMPLIANT_MODEL`.
2. **Prompt cache:** a target cannot read another model’s KV cache. On `google/gemini-3.5-flash-lite`, `medium` → `high` dropped `cacheRead` `4,098 → 0` (`input 6,906` uncached). Because `google/gemini-4-hydrogen` returned `503` in Phase 0 and Phase 4, policy `1.1.0` promoted `google/gemini-3.5-flash` (`cacheRead 8,860` at `10.8K` input, `0` at `5.6K–6.4K`, `0` on call 3 within TTL).
3. **Tool/reasoning formats:** providers differ; Pi translates tool schemas, but provider signatures are not portable, so a model change can cost correctness as well as tokens.

**Compaction:** Pi auto-compacts when `contextTokens > contextWindow - reserveTokens` (`16,384` default), keeping `keepRecentTokens` (`20,000` default) and replacing older spans with a summary. Because the serialized prefix changes completely, the plugin subscribes to `session_compact`, increments `compactionCount`, and immediately sets `isCacheWarm = false` for all models, making the post-compaction turn a zero-penalty switch window.

---

## 4. Empirical Mid-Run Switch Test & Phase 0 Evidence

- **Method:** a probe extension (`switch-probe.ts`) ran inside `pi-sandbox:1.8.0` with `pi -p --no-session --provider groq --model openai/gpt-oss-20b` on a multi-step tool task. At `turn_end` after Turn 0 (`stopReason: "toolUse"`), it called `await pi.setModel("openai/gpt-oss-120b")` and logged `model_select` plus every `before_provider_request` payload. Evidence: [`runs/phase0/probes/switch-probe.jsonl`](runs/phase0/probes/switch-probe.jsonl).
- **Observed:** `pi.setModel()` returned `true`, emitted `model_select` (`gpt-oss-20b → gpt-oss-120b`), and the **next** `before_provider_request` (Turn 1) dispatched `payload.model = "openai/gpt-oss-120b"` in the same agent loop. `pi.setThinkingLevel("high")` took effect on Turn 2 (`reasoning_effort: "high"`).
- **Harbor proof:** `SmokePi` subclassed `harbor.agents.installed.pi:Pi`, injected a trivial extension, and Harbor `0.28.0` ran the container task (`1/1`, reward `1.0`, 51 s, `$0.00040489`), collecting an 8-event `plugin-smoke-trace.jsonl` in [`runs/phase0/smoke-check__phase0-final/`](runs/phase0/smoke-check__phase0-final/). The real router plugin also loads under Pi `1.8.0` ([`runs/phase0/router-plugin-load.console.jsonl`](runs/phase0/router-plugin-load.console.jsonl)). The full `RoutedPi` held-out sweep belongs to Phase 5.
