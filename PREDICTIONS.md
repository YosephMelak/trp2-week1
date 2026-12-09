# Predictions (`PREDICTIONS.md`)

**Frozen at the interim commit.** Each probability is that the scenario happens in our own runs this week (Phase 4 tuning and the Phase 5 held-out `A`, `B`, `Best` runs), scored at the final against `FAILURES.md` with a Brier score (Brier 1950). "Happens" means the named trace pattern below appears in at least one run's decision records or provider usage under `runs/` or `traces/`.

The four scenarios are in [interim/world/](interim/world/) on the world `software/copperline-agent`. Sources for every mechanism are in [interim/SOURCES.md](interim/SOURCES.md).

| Scenario | Cause | Probability |
| :--- | :--- | :---: |
| `cheap-lane-429s`: zero-usage turns on the cheap lane | Provider (Groq) | **0.65** |
| `warm-on-paper`: switches priced against a cache that is already cold | Plugin | **0.50** |
| `payments-on-the-cheap-lane`: sensitive turns below their floor | Plugin | **0.15** |
| `missing-thought-signature`: stuck in the tool loop | Pi / provider | **0.10** |

---

## `cheap-lane-429s`: 0.65

**Counts as happening if:** a call on `groq/openai/gpt-oss-20b` is rejected for the rate limit (HTTP `429`, reported usage `0`) during a task, in any configuration that uses Groq (`B`, `Best`, or a `Best` sub-task).

- We have already seen it. In Phase 0, a ~5.0K-token prompt on `gpt-oss-120b` returned `prompt_tokens 4,969`; the next request was rejected with `Limit 8000, Used 4840, Requested 4977` and `retry-after: 14`. This was a single session, without Harbor's parallelism.
- Rule `P4` (`maxPrefixTokens: 4,500`) limits one call's prefix in one session. It does not count tokens per minute, and it does not count other sessions or `routed_subtask` children on the same key. A multi-turn SWE-rebench task makes several calls a minute, so a 4,500-token prefix fits `P4` and still exceeds `8,000 TPM` on the second fast call.
- Config `B` pins Groq for the whole task, with no `P4` promotion away from it. That makes `B` alone a likely source.
- Why not higher: `Best` sends sub-tasks with short specs (`1k–3.5k` tokens) and promotes long prefixes to Tier 2/3. And `P2` provider-health fallback changes model after `>= 2` consecutive `429`s, so a hit in `Best` is short, though it is still a hit.

## `warm-on-paper`: 0.50

**Counts as happening if:** a decision record has `cacheWarm=true` (or a stay or switch estimate priced at the cached-read rate), and the provider reports `cacheRead = 0` for that same call, on a prefix above the model's cache minimum.

- `SwitchCostModel.isCacheWarm` (`src/switch-cost.ts`) decides warmth from elapsed time against `ttlSec` only. Its cache key is the model id alone (`cacheKey()` returns `modelKey`), with no effort and no prefix hash. A warm guess is never checked against provider usage before the decision; usage is reconciled only after `message_end`.
- Gemini's implicit cache is best effort. In Phase 0, `gemini-3.5-flash-lite` read `4,105` and `4,098` tokens from cache on calls 2–3, and changing effort `medium -> high` dropped `cacheRead` to `0` on the next call (`input 6,906`). The plugin prices that effort change correctly when it makes it (`effortChangeResetsCache`). Any other provider-side miss inside the TTL window is still counted as warm. (`gemini-4-hydrogen` was `503` at test time, so no hydrogen number is claimed.)
- Compaction is handled: `session_compact` sets `cacheInvalidatedByCompaction`. That is why this is not higher.
- Why 0.50: the mechanism is structural and Gemini is used on most `Best` turns. Whether a miss lands on a decision turn, and not on a quiet stay turn, depends on how often `P7`/`P6` evaluate a switch on warm Gemini sessions. We have not measured that on SWE-rebench yet.

## `payments-on-the-cheap-lane`: 0.15

**Counts as happening if:** a call made after its session or sub-task has touched a sensitive path (`payments/`, `auth/`, `billing/`, `crypto/`, `security/`, `.env`, `migrations/`) runs below Tier 3, or below effort `medium`. A call the policy rejects (`NO_FLOOR_COMPLIANT_MODEL`) does not count: nothing is sent below the floor.

- The floor itself is strong, and it covers sub-tasks. `P0` and `P3` set a sticky `sensitivePathLock` from paths, shell arguments and prompt text (`src/signals.ts`). `routed_subtask` re-checks the spec text and sends a locked parent's sub-tasks to the pinned frontier model (`src/index.ts`). `test/router.test.ts` covers the floor.
- Two weaknesses we found in our own audit are fixed, and each has a regression test (`G2` and `G7` in `KNOWN_GAPS.md`):
  1. A `routed_subtask` child used to run with `--no-extensions`, so no router was inside it. It is now launched with the router extension and `COPPERLINE_POLICY_PATH`, so the child enforces the floor itself.
  2. The `P4b` fallback used to pick the Tier 2 `nvidia/mistralai/mistral-large-4-1t-a52b` under a Tier 3 floor. It now requires `tier >= minTier`. If no model qualifies it holds only a current model that meets the floor; otherwise it rejects the call.
- What remains open:
  1. The `G7` fix is checked only at the argument and unit-test level. No saved run launches a live `routed_subtask` child and shows it enforcing the floor (`runs/phase2/README.md`, section 6). This is the main reason the number is not lower.
  2. The sub-task sensitivity check reads `goal`, `relevantFiles` and `verificationCommand`, but not `constraints` or `expectedOutput`. A sensitive path named only there does not lock the sub-task.
  3. A child that starts on `groq/openai/gpt-oss-20b` with an empty `relevantFiles` and then opens `payments/` code is locked only after that tool result. `P4b` blocks the switch into Gemini mid tool loop, so the next call is rejected, not sent. That is a failed call and a `FAILURES.md` entry, but not this scenario.
- Why 0.15, down from the 0.25 we first drafted: the two ways under the floor that we knew of are closed in code. What is left is an unverified live child and a narrow spec check. It is not lower because SWE-rebench is open-source Python, where an `auth/` package is common (Django's `contrib/auth/` is one), so the floor will fire on some tasks and the live-child gap gets exercised.
## `missing-thought-signature`: 0.10

**Counts as happening if:** a Gemini call in our runs fails with `400 INVALID_ARGUMENT ... missing a thought_signature`.

- We have reproduced it. In the Phase 0 cross-provider probe (`runs/phase0/probes/cross-provider-probe.jsonl`), a session on Pi `1.8.0` that switched from `groq/openai/gpt-oss-20b` to `google/gemini-3.5-flash-lite` mid tool loop was rejected on the next call with `400 INVALID_ARGUMENT: Function call is missing a thought_signature`; later retries succeeded. Pi does not carry `thoughtSignature` across a model change.
- `P4b` exists for this case. Once `hasToolCallsInHistory` is true, it blocks any switch into a different `google/*` model (it holds the current model or falls back to a non-Google one). Config `A` is pinned to Gemini and never changes model.
- What remains: a switch into Gemini on a path `P4b` does not see. One is the kill switch (`/route pin` or `/route off`, rule `P8`), which outranks `P4b`. If someone pins to Gemini mid tool loop from a Groq session, the call fails. Our held-out runs do not use `/route` by hand, so this is unlikely.

## Why the spread

- Highest: the provider limit we hit in a plain probe, which no rule measures per minute.
- Next: a structural weakness in our own cost model. It is likely to show, but only on certain turns.
- Lower: a floor breach that needs a sensitive path in the task and a gap we have already fixed in code but not yet watched in a live sub-task run.
- Lowest: a failure we already guard against by name.
