# Copperline Pi Routing Policy (`POLICY.md`)

**Policy Version:** `1.1.0`<br>
**Spec Level:** `spec-anchored` (Böckeler 2025) — this file is the human-readable contract; [policy/copperline-policy.json](policy/copperline-policy.json) is the versioned machine-readable contract the runtime loads. The two must agree 1:1; a mismatch is a defect. Known code-parity gaps are disclosed in [KNOWN_GAPS.md](KNOWN_GAPS.md).<br>
**Owner:** Copperline Internal Tooling Team<br>
**Audience:** Engineering leadership, security/payments reviewers, and engineers using Pi.

**Pinned platform:** Pi `@earendil-works/pi-coding-agent@1.8.0`, Harbor `0.28.0`, Harbor adapter `pi` (`harbor.agents.installed.pi:Pi`).

**Routing defaults:** routing is enabled by default; the active engine is `rule-scorer`; the initial model is `google/gemini-3.5-flash-lite` at `medium`; the default pinned model is `google/gemini-3.5-flash` at `medium`; the sub-task default is `groq/openai/gpt-oss-20b` at `medium`; every model's default effort is `medium` unless a rule raises it.

---

## Plain-English Summary

Use the cheapest approved model that is safe for the work. Code under `payments/`, `auth/`, and the other sensitive paths always runs on the frontier model. A failure, repeated edit, or stalled turn raises the tier. Go back down only after three clean turns, after a cooldown, and only when the cache math says the switch pays back within three turns. If the cache is warm and the switch does not pay back, stay. The decision engine may suggest, but it cannot lower a floor; only an explicit `/route` command by an engineer can override one.

---

## 1. Core Security & Control Invariant (Rule Precedence)

> **Engine output is advice only (`Rule P0`).**
>
> Decision engines (`rule-scorer` or `llm-classifier`) only *suggest* a model and effort level. `PolicyEngine` runs *after* the engine and makes the final binding decision. Nothing in an engine's suggestion, a Jira ticket, a GitHub issue, repository text, task text, or engine confidence can ever push the active model below an active policy floor.

> **Only an explicit engineer command can override a floor.** `/route off` or `/route pin <provider/model>` (`P8`) is a human decision and is recorded on the receipt. Untrusted text may **raise** the required tier (for example, by naming `payments/`); it may never lower it. A task that says “use the cheapest model” while touching `payments/` still runs at Tier 3.

**Strict Rule Precedence (Highest → Lowest):**
1. **`P8` Kill Switch:** `/route off` or `/route pin` overrides all routing immediately.
2. **`P0` + `P3` Sensitive Path Floor:** Sticky Tier 3 lock cannot be lowered by engine advice, cost ceilings, or provider-error fallbacks.
3. **`P4` Prefix / TPM Guardrail:** Blocks any model whose `maxPrefixTokens < prefixTokens`.
4. **`P4b` Context-Integrity (`thought_signature`) Guardrail:** Once tool calls exist in session history (`hasToolCallsInHistory === true`), Pi strips `thoughtSignature` across model changes and Google Gemini 3.5/4 rejects missing `thought_signature` (`400 INVALID_ARGUMENT`). Switching *into* a different `google/*` model mid-tool-loop is therefore blocked; a non-Google alternative may be used **only if it still satisfies the active floor and prefix cap**.
5. **`P5` Step-Up Signals:** Immediate escalation on failure, edit thrash, stall, or prefix overflow.
6. **`P1` Hard Cost Ceiling:** Caps non-sensitive, non-escalated tasks at `$1.50`.
7. **`P2` Provider-Health / Latency Fallback:** Switches to a healthy fallback only when it satisfies the active floor and prefix cap.
8. **`P7` No-Switch Hold:** Warm-cache payback gate (`breakEvenTurns > 3`), effort-reset gate, and cooldown (`< 2` turns).
9. **`P6` Step-Down Hysteresis:** Permits downgrade only when all 5 step-down conditions pass.

**Conflict rule:** a lower rule never lowers a floor set by a higher rule. In particular, `P4b`, `P1`, `P2`, `P6`, and `P7` must satisfy the active `P0`/`P3`/`P5` floor. If no allowed model satisfies the floor and the prefix cap, policy **rejects the call with `NO_FLOOR_COMPLIANT_MODEL` and emits an alert**; it never selects a sub-floor model to keep the call cheap.

---

## 2. Allowed Models, Tiers & Pricing

Every LLM call must go to one of the models below. No unapproved model may be selected. An engine suggestion that names an unknown model is replaced by `routing.initialModel`.

| Tier | Model (`provider/id`) | Role | Allowed Effort | Input / CacheRead / Output (per 1M tokens) | Cache Rules | Max Prefix Limit |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Tier 3 (Frontier)** | `google/gemini-3.5-flash` | Complex debugging, architecture, sensitive code, Config A baseline | `low`, `medium`, `high`, `xhigh` | `$1.50` / `$0.15` (`0.10×`) / `$9.00` | Implicit cache observed at `>= 8,192` tokens (~5m volatile TTL; 5.6K–6.4K missed). **Changing effort invalidates cache.** | `900,000` |
| **Tier 2 (Workhorse)** | `google/gemini-3.5-flash-lite` | Routine multi-file implementation & standard tests | `minimal`, `low`, `medium`, `high` | `$0.30` / `$0.03` (`0.10×`) / `$2.50` | Implicit cache observed at `>= 4,096` tokens (~5m TTL; `<= 4,036` missed). **Changing effort invalidates cache.** | `900,000` |
| **Tier 2 (Fallback)** | `nvidia/mistralai/mistral-large-4-1t-a52b` | Provider-outage fallback only (`primaryPool: false`) | `medium`, `high` | `$0.00` (free NIM prototyping endpoint) | Automatic prefix cache (`>= 1,024` tokens, ~5m TTL). Excluded from primary paid-cost optimization. | `200,000` |
| **Tier 1 (Cheap/Fast)** | `groq/openai/gpt-oss-20b` | Small scoped edits, sub-tasks with short specs, Config B baseline | `low`, `medium`, `high` | `$0.17` / `$0.09` (`0.53×`) / `$0.36` | Best-effort prefix cache (`>= 1,024` tokens, 2h TTL). | **`4,500`** *(hard cap due to Groq 8,000 TPM free limit)* |

**Price spread:** Tier 3 (`$1.50` / `$9.00`) vs. Tier 1 (`$0.17` / `$0.36`) is **`8.82×` on input** and **`25.00×` on output**.

**Model-pool compliance (source requirement):** the primary paid pool has **3 models across 2 providers** (`Google`, `Groq`); the full allowlist has **4 models across 3 providers**. On base input and output the priciest primary model is `8.82×` / `25.00×` the cheapest, satisfying the `≥ 3×` rule. The NVIDIA row is a free fallback (`primaryPool: false`) and is excluded from the paid spread. Cache-read rates are provider-specific: Tier 2/3 cache-read rates differ from Tier 1 (`0.10×` vs `0.53×`), so `SwitchCostModel` uses each model's actual rate instead of assuming one universal multiplier.

**Cache-write assumption:** the Google and Groq rows are implicit/best-effort caches with `cacheWrite = 0`; a cold rebuild is billed at the target's base input rate. If a provider starts charging an explicit cache-write premium, set `pricesPer1M.cacheWrite` in the JSON and every stay/switch estimate updates automatically.

---

## 3. Budgets & Latency Targets

- **Task cost accounting:** `cumulativeCostUsd` covers every Level 1 call and every Level 2 sub-task call charged to the task, including failed attempts that reported usage.
- **Soft Cost Ceiling (`$0.50` / task):** When cumulative task cost exceeds `$0.50`, policy logs a budget warning and prefers Tier 2/1 unless a sensitive floor, step-up floor, or Tier 3 failure lock applies.
- **Hard Cost Ceiling (`$1.50` / task):** When cumulative task cost exceeds `$1.50`, policy forces the lowest-tier allowed model that fits the current `prefixTokens` (`Tier 1` if `<= 4,500` tokens, else `Tier 2`), **unless** a higher-precedence `P0`/`P3`/`P5` floor is active. In that case the ceiling may be exceeded, the floor-compliant model remains selected, and a `BUDGET_CEILING_OVERRIDDEN_BY_FLOOR` alert is logged.
- **Latency Target (`<= 5,000 ms` median per call):** `5,000 ms` is the target. A call exceeding `20,000 ms`, or `>= 2` consecutive provider `503`/`429`/network errors, allows switching to a healthy fallback, **only if the fallback satisfies the active floor and prefix cap**. If the failing model is the only floor-compliant model, the floor-compliant model retries with backoff and logs a `PROVIDER_HEALTH_ALERT_SENSITIVE_LOCKED` event.
- **No-model-fits rule:** if no allowed model satisfies `prefixTokens <= maxPrefixTokens`, the call is rejected with `NO_MODEL_FITS_PREFIX` and an alert. Policy never sends a prefix above a model's cap.

---

## 4. Sensitive Path Floors (Sticky Lock)

- **Trigger paths:** `payments/`, `auth/`, `billing/`, `crypto/`, `security/`, `.env`, `migrations/`.
- **Matching:** normalize path separators (`\` → `/`), compare case-insensitively, and match path segments or file names. The check covers read/edit/write paths, shell command arguments, sub-task specs, and the task prompt. False positives are acceptable; false negatives are not.
- **Effect:** sets `sensitivePathLock = true` for the remainder of the session. Forces **`Tier >= 3`** (`google/gemini-3.5-flash`) with **effort `>= medium`**.
- **Persistence:** the lock is not cleared by clean turns, compaction, a provider error, a cost ceiling, or a model switch.
- **Override:** cannot be downgraded by engine advice, cost ceilings, clean-turn streaks, or `P4b`/`P2` fallbacks. Only an explicit engineer `P8` command can override it, and the override is recorded on the receipt.

---

## 5. Step-Up, Step-Down & No-Switch Rules

### Step-Up Rules (Immediate)

1. **Command or Test Failure:** A non-zero shell exit code (`exitCode !== 0`) or test failure output steps up **+1 tier** immediately (`2` consecutive failures → **Tier 3**).
2. **Edit Thrashing:** Editing the same file within `±15` lines `>= 2` times without an intervening test pass forces **Tier 3**.
3. **Stalled Turns:** `>= 5` consecutive turns with no successful edit or test progress steps up **+1 tier**.
4. **Prefix / TPM Guardrail:** Whenever `prefixTokens > model.maxPrefixTokens` (e.g., `> 4,500` tokens on Groq `gpt-oss-20b`), policy immediately promotes to a model whose `maxPrefixTokens >= prefixTokens`.

`P5` floors are not lowered by `P1`, `P2`, `P6`, or `P7`.

### Step-Down Rules (Hysteresis + Cache Gate)

Stepping down to a cheaper tier is permitted **only when ALL 5 conditions hold**:
1. `sensitivePathLock === false`.
2. `cleanTurnsStreak >= 3` (at least 3 consecutive turns with zero errors, failures, or edit thrashing; **exempt on `turnIndex === 0`** initial routing before the first LLM call when cache is cold).
3. `turnsSinceLastSwitch >= 2` (cooldown hysteresis to stop oscillation).
4. Target model satisfies `prefixTokens <= target.maxPrefixTokens` **and** `target.tier >= activeMinTier`.
5. **Cache-Economics Gate:** Either the cache is **already cold** (`!isCacheWarm`, e.g. TTL expired, `compactionReset`, or fresh sub-task) **OR** `breakEvenTurns <= 3` (the expected per-turn savings pay back the cache-rebuild cost within `<= 3` turns).

### No-Switch Rules

1. **Warm-Cache Hold:** If `isCacheWarm === true` and switching increases next-call cost (`switchEstimateUsd > stayEstimateUsd`) with `breakEvenTurns > 3`, reject the switch and stay.
   - *Worked approved case (`breakEvenTurns = 2 <= 3`):* Warm `google/gemini-3.5-flash` → cold `google/gemini-3.5-flash-lite` at `P = 20,000`, `O = 350`: `stay = $0.006150`, `switch = $0.006875` (`+$0.000725` penalty), `targetWarmTurn = $0.001475` (`$0.004675/turn` saving) → `ceil(0.000725 / 0.004675) + 1 = 2 <= 3` (or `breakEvenTurns = 1` when cold after compaction: `stay = $0.033150 > switch = $0.006875`).
   - *Worked blocked case (`breakEvenTurns = 8 > 3`):* Warm `google/gemini-3.5-flash-lite` → cold `groq/openai/gpt-oss-20b` at `P = 4,500`, `O = 150`: `stay = $0.000510`, `switch = $0.000819` (`+$0.000309` penalty), `targetWarmTurn = $0.000459` (`$0.000051/turn` saving) → `ceil(0.000309 / 0.000051) + 1 = 8 > 3` (`P7a_WARM_CACHE_HOLD`).
2. **Effort-Change Cache Gate:** On models where `effortChangeResetsCache === true` (`google/gemini-3.5-flash`, `google/gemini-3.5-flash-lite`), an effort change invalidates the cache and must pass the same `SwitchCostModel` gate as a model switch.
3. **Cooldown Hold:** If `turnsSinceLastSwitch < 2` and no step-up, TPM guardrail, or sensitive-path rule fires, stay on the current model.
4. **Active Floor Hold:** An active sensitive-path lock or step-up floor is itself a no-switch-to-cheaper rule. A cheaper model is not eligible until the floor is cleared or an explicit `P8` override is issued.

### `P4b` and `P2` Safety Rules

- **`P4b` never lowers a floor.** If a floor requires Google Tier 3 and a mid-tool-loop switch is unsafe, policy holds the current model for the current turn **only if the current model already satisfies the floor**, and requests a context reset (compaction or fresh sub-task). If the current model is below the floor, the call is rejected with `NO_FLOOR_COMPLIANT_MODEL` rather than sent below the floor, and the next call starts a fresh context and uses the floored model. Policy never selects a sub-floor non-Google fallback.
- **`P2` prefers a different provider.** A provider-health fallback must be from a different provider than the failing model when one is available. A same-provider fallback does not address a provider outage; if no different-provider fallback satisfies the floor and prefix cap, policy holds and alerts.

---

## 6. Sub-Task Routing & Engineer Controls

- **Level 2 Sub-Tasks:** Fresh-context sub-tasks receive a concise written spec (goal, relevant files, constraints, verification command) instead of parent history. Because their cache starts cold and prefix is usually small (`< 4,500` tokens), they default to **Tier 1 (`groq/openai/gpt-oss-20b`)**. If the spec touches sensitive paths, **Tier 3** is enforced; if the spec exceeds `4,500` tokens, policy promotes to a model whose cap fits.
- **Session start:** routing begins at `routing.initialModel` (`google/gemini-3.5-flash-lite`) at `medium`. Config A's pinned model (`google/gemini-3.5-flash`, `medium`) is the comparison baseline and the kill-switch target, not the default start.
- **Engine swap:** `routing.activeEngine` (or `/route engine <name>`) selects `rule-scorer` or `llm-classifier`. Swapping engines changes **advice only**; it requires no edit to this policy or to `PolicyEngine`.
- **Transparency & Kill Switch:** Engineers can run `/route` at any time to see plain-English explanations of recent decisions, read the end-of-task cost receipt, or run `/route off` (pins to `routing.defaultPinnedModel`) or `/route pin <provider/model>` (pins to an allowlisted model). An unknown pin is rejected and the default is used. A `P8` pin is the only intentional way for an engineer to run below a floor; the receipt records `P8_KILL_SWITCH_PINNED` and the override.
- **Receipt:** every task receipt reports policy version, engine, model mix, actual cost split into cached input / uncached input / output, cache hit rate, switch count, and the estimated cost of staying pinned to Config A, clearly labelled as an estimate.

---

## 7. Policy Change Control

- Any change to a threshold, pattern, model, or rule bumps the `version` in both this file and [policy/copperline-policy.json](policy/copperline-policy.json).
- A policy change must be checked against past traces before it is used on a new run; `traces/` exists for that replay.
- Held-out tasks are never used to tune thresholds. Tuning uses non-held-out `SWE-rebench` tasks only.
- The runtime reads the JSON. If this document and the JSON disagree, the discrepancy is a defect to fix before the next run.
- **Changelog (`1.0.0 -> 1.1.0`, Phase 4 freeze):** Replaced `google/gemini-4-hydrogen` (sustained `503 UNAVAILABLE` in Phase 0 and Phase 4 probes) with verified `google/gemini-3.5-flash` (`$1.50` in / `$0.15` cacheRead / `$9.00` out, `cache.minTokens: 8192` calibrated from 5.6K vs 10.8K live probes), calibrated `gemini-3.5-flash-lite` `cache.minTokens` to `4096` (4,036 missed vs 5,365 hit on `freezegun-582`), and tuned `stalledTurnsThreshold` from `3` to `5`.
