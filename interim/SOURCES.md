# Interim sources (`interim/SOURCES.md`)

Each mechanism in our Sim Hours world `software/copperline-agent` ([world.yaml](world/world.yaml)) and its four scenarios, with where it is documented (source alias from [TRP2 Week 1.md](../TRP2%20Week%201.md)) or where we observed it ourselves.

Sim Hours has no "model router" or "prompt cache" component kind. Each scenario therefore uses the closest catalog fault mechanism that has a simulation driver, so Admission can compute the symptom. The table gives the Copperline mechanism and the catalog stand-in side by side.

## Scenarios

| Scenario | Cause | Copperline mechanism | Sim Hours stand-in (target) | Source |
| :--- | :--- | :--- | :--- | :--- |
| [`payments-on-the-cheap-lane`](world/payments-on-the-cheap-lane/) | Plugin | A router release tags sub-task turns from a payments or auth session as something other than floor, so the sensitive-path gate does not hold them and they run on the cheap model. | `gate-bypassed-by-mislabelled-source` (`policy-floor` gate, writer `router`) | **Found in our own Phase 2 audit, not seen in a live run:** gap `G7` in [KNOWN_GAPS.md](../KNOWN_GAPS.md) (a Level 2 child launched with `--no-extensions` had no router, so a sub-task turn lost its floor). It is fixed, with the regression test `Level 2 child loads the policy extension instead of no-extensions (G7)` in `test/router.test.ts`. The scenario imagines a later release losing the floor tag on sub-task turns again. Floor design: *Jev injection report 2026* (text can move an engine, so the floor must not depend on engine output). Our code: sticky `sensitivePathLock` in `src/signals.ts`, sub-task floor check in `src/index.ts`, `P0`/`P3` in [POLICY.md](../POLICY.md) |
| [`warm-on-paper`](world/warm-on-paper/) | Plugin | The switch-cost model believes a cache is warm when the provider has already dropped it, so a switch or effort change is priced at the cached-read rate and the next call pays full input. | `stale-enrichment-cache` (`cache-state` worker, job `pull-cache-usage`) | *Prompt caching prices A*, *Prompt caching prices B* (cache read rates and lifetimes). **Observed** (below): effort change on `gemini-3.5-flash-lite` dropped `cacheRead` `4,098 -> 0`. *Pi extensions* (`session_compact`; compaction rewrites the prefix) |
| [`missing-thought-signature`](world/missing-thought-signature/) | Pi / provider | Pi `1.8.0` drops Gemini's `thoughtSignature` from earlier function-call turns when the model id changes; Gemini rejects the next call with `400 INVALID_ARGUMENT`. | `renamed-field-read-as-default` (`pi-frontier` reader pinned to history format v1, writer `pi-runtime`) | **Observed** (below), Phase 0: [`runs/phase0/probes/cross-provider-probe.jsonl`](../runs/phase0/probes/cross-provider-probe.jsonl). *Pi extensions* (`pi.setModel`, `model_select`) |
| [`cheap-lane-429s`](world/cheap-lane-429s/) | Provider | Groq's free-tier limit is counted per organisation per minute; our `P4` guardrail limits only one session's prefix, so concurrent sessions or fast turns overrun it, and the rejected call reports zero usage. | `rate-limit-per-process` (`pi-cheap` worker against `groq`) | **Observed** (below), Phase 0. *Gateway free-tier limits* (free tiers have tight request and token limits) |

## Mechanisms we observed ourselves (Phase 0)

These probes were run in `pi-sandbox:1.8.0` (Pi `1.8.0`), as recorded in [`runs/phase0/README.md`](../runs/phase0/README.md) and in Phase 0 of [IMPLEMENTATION_CHECKLIST.md](../IMPLEMENTATION_CHECKLIST.md). The Phase 2 Harbor run in [`runs/phase2/`](../runs/phase2/) shows that the router loads and routes. It did not observe any mechanism in the table below.

| Mechanism | What we saw | Used in |
| :--- | :--- | :--- |
| Pi `1.8.0` drops `thoughtSignature` across a model change, and Gemini rejects the call | A session mid tool loop that switched from `groq/openai/gpt-oss-20b` into `google/gemini-3.5-flash-lite` got `400 INVALID_ARGUMENT: Function call is missing a thought_signature in functionCall parts`; retries succeeded. `google/gemini-4-hydrogen` was unavailable (`503`) at test time. File: `runs/phase0/probes/cross-provider-probe.jsonl`. Led to rule `P4b`. | `missing-thought-signature` |
| Effort change starts a new Gemini cache | `gemini-3.5-flash-lite` at `medium`: call 2 `cacheRead 4,105`, call 3 `cacheRead 4,098`. Changed to `high`: call 4 `cacheRead 0`, `input 6,906` billed uncached. | `warm-on-paper` |
| Groq free-tier `8,000 TPM` ceiling, `usage: 0` on the rejected call | A ~6.4K-token prompt on `gpt-oss-120b` returned `prompt_tokens 4,969` on attempt 1 (`x-ratelimit-limit-tokens: 8000`, remaining `3,023`), then HTTP `429` on attempt 2: `Limit 8000, Used 4840, Requested 4977`, `retry-after: 14`. Cache granularity is `1,024` tokens (`cacheRead 1,024` on the first cross-provider call; `1,536` on the fourth switch-probe call). Led to `P4` (`maxPrefixTokens 4,500`). | `cheap-lane-429s` |
| Mid-run `pi.setModel()` takes effect on the next LLM call; a cross-provider switch drops thinking blocks | `pi.setModel` inside `turn_end` changed `payload.model` on the very next `before_provider_request`. Switching `groq -> google` left Groq's `thinking` block out of Gemini's `contents`. | world cards (`pi-runtime`, `gemini`) |

**Evidence location:** every probe script and its JSONL output lives under [`runs/phase0/probes/`](../runs/phase0/probes/), indexed by [`runs/phase0/README.md`](../runs/phase0/README.md).

**How strong each observation is:**

- The effort-change cache drop is one observation (call 4 of one probe), on `gemini-3.5-flash-lite`, not on the `gemini-4-hydrogen` the world shows. Gemini's implicit cache is best effort, so one miss does not prove the cause.
- The Groq `429` was measured on `gpt-oss-120b`. The world and the policy use `gpt-oss-20b`. We assume the same `8,000` tokens-a-minute limit.
- The `thought_signature` failure was one session. Retries succeeded.

## Other documented mechanisms in the world

| Mechanism | Source alias | Where in the world |
| :--- | :--- | :--- |
| Cached reads at `0.05x`–`0.10x` of input; a switch on a warm prefix can cost more than staying | *Prompt caching prices A*, *Prompt caching prices B*, *Auto routers* | `gemini` and `groq` cards, `kb-policy` |
| `before_provider_request` changes near the front of the prompt cause cache misses; compaction replaces the history with a summary | *Pi extensions* | `pi-runtime` card |
| Engine advice moved by injected text | *Jev injection report 2026* | `router` card (advice never lowers a floor) |
| Per-step routers can do no better than a pinned baseline | *TwinRouterBench 2026*, *Scrouting 2026* | why `harbor-ci` runs `A`, `B` and `Best` |
| Harbor's Pi adapter (`harbor.agents.installed.pi:Pi`) runs Pi in task containers | *Harbor agents*, *Harbor SWE-rebench dataset* | `harbor-ci` |

## Where the world simplifies reality

- Lanes are queues of turns, not sessions. The simulation has no prefix tokens, so cost appears only through static decision records, receipts and call counts.
- In `missing-thought-signature`, Pi's model-change behaviour is shown as a reader stuck on an old history format. In real Pi, the signature is dropped when the model id changes, not because of a format version.
- In `warm-on-paper`, the cause is a refresh job serving a stale reading. In our real plugin there is no refresh job: warmth is a timing guess (`isCacheWarm` against `ttlSec`, keyed by model only), which can be wrong without anything going stale.
- In `cheap-lane-429s`, Groq's limit is counted in calls a minute. Real Groq counts tokens a minute.
- In `warm-on-paper`, the decision records show an effort change priced as if the cache were warm (`stay` equals `switch`). Our real plugin prices an effort change on Gemini as a cache rebuild (`effortChangeResetsCache` in `src/switch-cost.ts`), and rule `P7b_EFFORT_CACHE_GATE_HOLD` holds it when it does not pay. In the scenario this only happens because the world's `cache-state` component serves a stale reading.
- In `payments-on-the-cheap-lane`, the sub-task turns lose their floor tag in a release. In our real plugin, a sub-task's floor comes from the spec text and the parent's lock, and the gap that once made it fail (`G7`) is fixed.
- On the diagram `pi-runtime` sits only on the frontier path (`router -> pi-runtime -> frontier-lane`). In real Pi, every call on either lane has its history serialised by Pi. It is drawn on one path so that the schema writer feeds the lane whose reader the `missing-thought-signature` fault pins; the cheap path (`router -> cheap-lane`) leaves Pi out of the picture.
- The world has two of the four pool models (`gpt-oss-20b` and `gemini-4-hydrogen`). `gemini-3.5-flash-lite` and the NVIDIA fallback are left out. The Level 2 sub-task runner appears only inside the scenarios, not as its own component.
- Pi's `before_provider_request` and compaction are shown as quirks on the `pi-runtime` card, and one `warm-on-paper` decision-record line shows a compaction. That line is written by hand: we did not force a live compaction in Phase 0, so no compaction was observed.
