# Design Document: Copperline Pi Model Router (`DESIGN.md`)

**Spec Level:** `spec-anchored` (Böckeler 2025) — kept synchronized with [POLICY.md](POLICY.md), [policy/copperline-policy.json](policy/copperline-policy.json), and `src/`. Known parity gaps: [KNOWN_GAPS.md](KNOWN_GAPS.md).<br>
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
| **`DecisionEngine`** | `suggest(features) → EngineAdvice { suggestedModel, suggestedEffort, confidence, rationale }`. Engine A `rule-scorer` is deterministic; Engine B `llm-classifier` is hosted. Swaps via `routing.activeEngine` or `/route engine <name>`. Blind to floors, budgets, and cache prices. |
| **`SwitchCostModel`** | `estimate(curModel, curEffort, tgtModel, tgtEffort, prefixTokens, nowMs) → SwitchCostEstimate`. Tracks `lastCallAt` vs. TTL, `prefixTokens`, `cacheWarm`, and `compactionCount`; never picks models. |
| **`PolicyEngine`** | `evaluate(...) → PolicyDecision`. Enforces `P0–P8` by precedence; treats engine output as advice only. |
| **`SignalTracker`** | Watches `tool_execution_end`, `turn_end`, `before_agent_start`, `session_compact` for failures, clean streak, `±15`-line thrash, stalls, sensitive lock, and compactions. Never mutates Pi's prompt. |
| **`ContextManager` / `SubtaskRunner`** | Builds `SubtaskSpec` (`goal`, `relevantFiles`, `constraints`, `verificationCommand`, `expectedOutput`) for isolated Level 2 child `pi`. Never dumps parent history or mutates Level 1 prefixes. |
| **`TraceLogger` / `/route`** | Emits JSONL traces, plain-English `/route` history, task receipts, and `/route off` / `/route pin`. |

**Engine swap:** changing `routing.activeEngine` changes advice only; `PolicyEngine`, floors, budgets, and economics remain unchanged.

---

## 2. Two Levels of Routing & Context Boundaries

| Level | Context received | Typical cost (input + assumed 350 output) |
| :--- | :--- | :--- |
| **Level 1 (per-call)** | Pi's native session context (`system` + tools + history), never mutated. Runs on `before_agent_start` / `turn_end`. | At `60,000` prefix: Tier 3 warm ≈ `$0.0122`; cold ≈ `$0.0932`. Warm switches require `breakEvenTurns <= 3`. |
| **Level 2 (sub-task)** | Fresh `pi -p --no-session --extension <router>` given only `SubtaskSpec` (zero parent history). Inherits `COPPERLINE_POLICY_PATH` floors. | At `3,000` prefix: Groq ≈ `$0.00064`; Flash-Lite ≈ `$0.0018`. Cache starts cold (no rebuild penalty). |

**Prefix integrity:** `before_provider_request` is strictly read-only telemetry; Level 1 never modifies system prompts, tool schemas, or front-prefix messages.

---

## 3. Switch-Cost Model, Worked Break-Even, Losses & Compaction

Let `P` = `prefixTokens`, `O` = expected output tokens (`350` default or rolling median), prices per 1M tokens.

- **Stay:** `stay = P × (cacheWarm ? cur.cacheRead : cur.input) / 1M + O × cur.output / 1M`
- **Switch:** `switch = P × (target.cacheWrite > 0 ? target.cacheWrite : target.input) / 1M + O × target.output / 1M`
- **Warmth:** `now - lastCallAt <= cur.ttlSec`, `P >= cur.cache.minTokens`, `!compactionReset`, and no effort change when `cur.effortChangeResetsCache`.
- **Break-even:** `1` if `switch <= stay`; else `ceil((switch - stay) / (stayWarmTurn - targetWarmTurn)) + 1` when `targetWarmTurn < stayWarmTurn`; else `null`. Warm step-downs block if `breakEvenTurns > 3` (`cacheWrite = 0` on Google/Groq implicit caches).

**Worked numeric examples (from `v1.1.0` rates):**
1. **Approved (`breakEvenTurns = 2 <= 3`):** Warm `gemini-3.5-flash` (`$0.15` read / `$9.00` out) → cold `flash-lite` (`$0.30` in / `$0.03` read / `$2.50` out) at `P = 20,000`, `O = 350`: `stay = $0.006150`, `switch = $0.006875` (`+$0.000725` penalty), `targetWarmTurn = $0.001475` (`$0.004675/turn` saving) → `ceil(0.000725 / 0.004675) + 1 = 2 <= 3`.
2. **Blocked (`breakEvenTurns = 8 > 3`, `P7a`):** Warm `flash-lite` → cold `gpt-oss-20b` (`$0.17` in / `$0.09` read / `$0.36` out) at `P = 4,500`, `O = 150`: `stay = $0.000510`, `switch = $0.000819` (`+$0.000309` penalty), `targetWarmTurn = $0.000459` (`$0.000051/turn` saving) → `ceil(0.000309 / 0.000051) + 1 = 8 > 3` (held until cold).

**What a switch loses (Phase 0):**

1. **Thinking blocks / `thought_signature`:** `gpt-oss-20b` → `flash-lite` mid tool loop hit `400 INVALID_ARGUMENT: missing thought_signature`. `P4b` blocks mid-loop `google/*` entries without lowering floors (rejecting `NO_FLOOR_COMPLIANT_MODEL` if no non-Google model fits).
2. **Prompt cache:** `flash-lite` `medium → high` dropped `cacheRead` `4,098 → 0`. Because `gemini-4-hydrogen` stayed `503`, `v1.1.0` uses `gemini-3.5-flash` (`cacheRead 8,860` at `10.8K`, `0` at `5.6K–6.4K`, `0` on call 3).
3. **Tool/reasoning schemas:** Provider signatures are non-portable.

**Compaction:** Pi auto-compacts above `contextWindow - reserveTokens` (`16,384`), keeping `keepRecentTokens` (`20,000`). Subscribing to `session_compact` increments `compactionCount` and forces `cacheWarm = false`, opening a zero-penalty switch window.

---

## 4. Empirical Switch, Context & Harbor Verification

- **Mid-run switch (Phase 0):** `switch-probe.ts` in `pi-sandbox:1.8.0` called `pi.setModel("openai/gpt-oss-120b")` at `turn_end`; Turn 1 dispatched `payload.model = "openai/gpt-oss-120b"` and `setThinkingLevel("high")` took effect on Turn 2 (`runs/phase0/probes/switch-probe.jsonl`).
- **Context & Harbor runs:** `SmokePi` (`1/1`, `51 s`, `$0.00040489`) in `runs/phase0/smoke-check__phase0-final/`, `RoutedPi` Phase 2/4 passes, live Level 2 (`runs/phase4/probes/subtask-traces/`), `src/index.ts` `before_provider_request` + `session_compact` verification (`test/router.test.ts`), and all 15 `HELDOUT.md` trials (`Best` `1/5`, `B` `0/5`, `A` `0/5`) are archived in `runs/` and `traces/` (`RESULTS.md`, `FAILURES.md`).
