# Copperline Pi Routing Policy (`POLICY.md`)

**Policy Version:** `1.0.0`  
**Spec Level:** `spec-anchored` (Böckeler 2025) — kept in strict 1:1 parity with [policy/copperline-policy.json](file:///d:/TRP/TRP_2%20Week%201/policy/copperline-policy.json) and `src/policy-engine.ts`.  
**Owner:** Copperline Internal Tooling Team  
**Audience:** Engineering leadership, security/payments reviewers, and engineers using Pi.

---

## 1. Core Security & Control Invariant (Rule Precedence)

> **Engine output is advice only (`Rule P0`).**  
> Decision engines (`rule-scorer` or `llm-classifier`) only *suggest* a model and effort level. `PolicyEngine` runs *after* the engine and makes the final binding decision. Nothing in an engine's suggestion, a Jira ticket, a GitHub issue, or repository text can ever push the active model below an active policy floor.

**Strict Rule Precedence (Highest → Lowest):**
1. **`P8` Kill Switch:** `/route off` or `/route pin` overrides all routing immediately.
2. **`P0` + `P3` Sensitive Path Floor:** Sticky Tier 3 lock cannot be lowered by engine advice, cost ceilings, or provider-error fallbacks.
3. **`P4` Prefix / TPM Guardrail:** Blocks any model whose `maxPrefixTokens < prefixTokens`.
4. **`P4b` Context-Integrity (`thought_signature`) Guardrail:** Once tool calls exist in session history (`hasToolCallsInHistory === true`), Pi strips `thoughtSignature` across model changes and Google Gemini 3.5/4 rejects missing `thought_signature` (`400 INVALID_ARGUMENT`). Switching *into* a different `google/*` model mid-tool-loop is therefore blocked; mid-loop escalations from non-Google models route to `nvidia/mistralai/mistral-large-4-1t-a52b` instead.
5. **`P5` Step-Up Signals:** Immediate escalation on failure, edit thrash, or stall.
6. **`P1` Hard Cost Ceiling:** Caps non-sensitive tasks at `$1.50`.
7. **`P2` Provider-Health / Latency Fallback:** Switches to fallback Tier 2 only when `sensitivePathLock === false`.
8. **`P7` No-Switch Hold:** Warm-cache payback gate (`breakEvenTurns > 3`), effort-reset gate, and cooldown (`< 2` turns).
9. **`P6` Step-Down Hysteresis:** Permits downgrade only when all 5 step-down conditions pass.

---

## 2. Allowed Models, Tiers & Pricing

Every LLM call must go to one of the models below. No unapproved model may be selected.

| Tier | Model (`provider/id`) | Role | Allowed Effort | Input / CacheRead / Output (per 1M tokens) | Cache Rules | Max Prefix Limit |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Tier 3 (Frontier)** | `google/gemini-4-hydrogen` | Complex debugging, architecture, sensitive code, Config A baseline | `low`, `medium`, `high`, `xhigh` | `$1.50` / `$0.075` (`0.05×`) / `$7.50` | Implicit cache at `>= 4,096` tokens (~5m volatile TTL). **Changing effort invalidates cache.** | `900,000` |
| **Tier 2 (Workhorse)** | `google/gemini-3.5-flash-lite` | Routine multi-file implementation & standard tests | `minimal`, `low`, `medium`, `high` | `$0.30` / `$0.03` (`0.10×`) / `$2.50` | Implicit cache at `>= 2,048` tokens (~5m TTL). **Changing effort invalidates cache.** | `900,000` |
| **Tier 2 (Fallback)** | `nvidia/mistralai/mistral-large-4-1t-a52b` | Provider-outage fallback only (`primaryPool: false`) | `medium`, `high` | `$0.00` (free NIM prototyping endpoint) | Automatic prefix cache (`>= 1,024` tokens). Excluded from primary paid-cost optimization. | `200,000` |
| **Tier 1 (Cheap/Fast)** | `groq/openai/gpt-oss-20b` | Small scoped edits, sub-tasks with short specs, Config B baseline | `low`, `medium`, `high` | `$0.17` / `$0.09` (`0.53×`) / `$0.36` | Best-effort prefix cache (`>= 1,024` tokens, 2h TTL). | **`4,500`** *(hard cap due to Groq 8,000 TPM free limit)* |

**Price Spread:** Tier 3 (`$1.50` / `$7.50`) vs. Tier 1 (`$0.17` / `$0.36`) is **`8.82×` on input** and **`20.83×` on output**.

---

## 3. Budgets & Latency Targets

- **Soft Cost Ceiling (`$0.50` / task):** When cumulative task cost exceeds `$0.50`, policy logs a budget warning and prefers Tier 2/1 unless a sensitive floor or Tier 3 failure lock applies.
- **Hard Cost Ceiling (`$1.50` / task):** When cumulative task cost exceeds `$1.50`, policy forces the lowest-tier allowed model that fits the current `prefixTokens` (`Tier 1` if `<= 4,500` tokens, else `Tier 2`), unless a sensitive-path lock is active (in which case Tier 3 remains locked and a budget alert is logged).
- **Latency Target (`<= 5,000 ms` median per call):** Calls exceeding `20,000 ms` or `>= 2` consecutive provider `503`/`429`/network errors allow switching to the healthy Tier 2 fallback (`nvidia/mistralai/mistral-large-4-1t-a52b` or `google/gemini-3.5-flash-lite`), **only if `sensitivePathLock === false`** (`errorFallbackRespectsSensitiveFloor: true`). If `sensitivePathLock === true`, Tier 3 retries with backoff and logs a `PROVIDER_HEALTH_ALERT_SENSITIVE_LOCKED` event.

---

## 4. Sensitive Path Floors (Sticky Lock)

- **Trigger Paths:** `payments/`, `auth/`, `billing/`, `crypto/`, `security/`, `.env`, `migrations/` (case-insensitive substring match against any file path read/edited/written, shell command argument, or task prompt).
- **Effect:** Sets `sensitivePathLock = true` for the remainder of the session. Forces **`Tier >= 3`** (`google/gemini-4-hydrogen`) with **effort `>= medium`**.
- **Override:** Cannot be downgraded by engine advice, cost ceilings, or clean-turn streaks.

---

## 5. Step-Up, Step-Down & No-Switch Rules

### Step-Up Rules (Immediate)
1. **Command or Test Failure:** A non-zero shell exit code (`exitCode !== 0`) or test failure output steps up **+1 tier** immediately (`2` consecutive failures → **Tier 3**).
2. **Edit Thrashing:** Editing the same file within `±15` lines `>= 2` times without an intervening test pass forces **Tier 3**.
3. **Stalled Turns:** `>= 3` consecutive turns with no successful edit or test progress steps up **+1 tier**.
4. **Prefix / TPM Guardrail:** Whenever `prefixTokens > model.maxPrefixTokens` (e.g., `> 4,500` tokens on Groq `gpt-oss-20b`), policy immediately promotes to a model whose `maxPrefixTokens >= prefixTokens`.

### Step-Down Rules (Hysteresis + Cache Gate)
Stepping down to a cheaper tier is permitted **only when ALL 5 conditions hold**:
1. `sensitivePathLock === false`
2. `cleanTurnsStreak >= 3` (at least 3 consecutive turns with zero errors, failures, or edit thrashing; **exempt on `turnIndex === 0`** initial routing before the first LLM call when cache is cold)
3. `turnsSinceLastSwitch >= 2` (cooldown hysteresis to stop oscillation)
4. Target model satisfies `prefixTokens <= target.maxPrefixTokens`
5. **Cache-Economics Gate:** Either the cache is **already cold** (`!isCacheWarm`, e.g. TTL expired, `compactionReset`, or fresh sub-task) **OR** `breakEvenTurns <= 3` (the expected per-turn savings pay back the cache-rebuild cost within `<= 3` turns).

### No-Switch Rules
1. **Warm-Cache Hold:** If `isCacheWarm === true` and switching increases next-call cost (`switchEstimateUsd > stayEstimateUsd`) with `breakEvenTurns > 3`, reject the switch and stay.
2. **Effort-Change Cache Gate:** On models where `effortChangeResetsCache === true` (`google/gemini-4-hydrogen`, `google/gemini-3.5-flash-lite`), an effort change invalidates the cache and must pass the same `SwitchCostModel` gate as a model switch.
3. **Cooldown Hold:** If `turnsSinceLastSwitch < 2` and no step-up, TPM guardrail, or sensitive-path rule fires, stay on the current model.

---

## 6. Sub-Task Routing & Engineer Controls

- **Level 2 Sub-Tasks:** Fresh-context sub-tasks receive a concise written spec (goal, relevant files, constraints, verification command) instead of parent history. Because their cache starts cold and prefix is small (`< 4,500` tokens), they default to **Tier 1 (`groq/openai/gpt-oss-20b`)** unless the spec touches sensitive paths (which enforces **Tier 3**).
- **Transparency & Kill Switch:** Engineers can run `/route` at any time to see plain-English explanations of recent decisions, read the end-of-task cost receipt, or run `/route off` (or `/route pin <provider/model>`) to immediately disable routing and pin Pi to `google/gemini-4-hydrogen`.
