# Executive Memo: Copperline Pi Model Router (`MEMO.md`)

**To:** VP of Engineering, Copperline  
**From:** Agent Systems Engineering (TRP2 Week 1)  
**Subject:** Held-Out Evaluation of Policy-Governed Pi Routing (`v1.1.0`)

## Recommendation

**Conditional pilot only — do not roll out automatic Turn-0 step-down to production yet.** Run `RoutedPi` (`google/gemini-3.5-flash-lite` default + `P3` sensitive-path Tier-3 locks + `P7b` warm-cache holds) behind an opt-in pilot with Turn-0 step-down disabled (`disable` `<= 1,350`-token downgrade to Groq) and billed Tier-1 API keys. Under our 5-task `HELDOUT.md` benchmark (`SWE-rebench` via `harbor==0.28.0`), `Best` (`RoutedPi`) was the only configuration to pass a task (`1/5`, `$0.21461` total spend, `77.0%` cache hit rate), whereas `B` (`groq/openai/gpt-oss-20b`) passed `0/5` (`$0.00524`) and `A` (`google/gemini-3.5-flash`) passed `0/5` (`$0.25120`) after hitting Gemini Free Tier's `20` requests/day cap.

## Held-Out Results Summary ([`RESULTS.md`](RESULTS.md))

| Config | Passed | Total Spend (Cost / Passed Task) | Cache Hit | Median Latency | Median Wall | Switches |
| :--- | :---: | ---: | ---: | ---: | ---: | :---: |
| **A** (`google/gemini-3.5-flash`) | `0/5` | `$0.25120` (`n/a`) | `61.8%` | `6,396 ms` | `166.1 s` | `0` |
| **B** (`groq/openai/gpt-oss-20b`) | `0/5` | `$0.00524` (`n/a`) | `1.8%` | `500 ms` | `235.0 s` | `0` |
| **Best** (`RoutedPi`, `rule-scorer`) | **`1/5`** | **`$0.21461`** (`$0.03291` cached / `$0.09827` uncached / `$0.08344` out) | **`77.0%`** | `5,951 ms` | `504.8 s` | `2` |

- **What routing saved:** On the solved task (`pyinfra-dev__pyinfra-1679_interface`), staying on `google/gemini-3.5-flash-lite` at `79.8%` cache hit cost **`$0.12445`** (`25` calls) vs. **`$0.66070`** estimated for pinned Config `A` in `receipt.json` (an `81%` modeled saving, unverified head-to-head because `A` hit `429` on Call 1).
- **What routing cost (`Where Best < A`):** `Best` ran slower (`504.8 s` vs. `166.1 s` because 4/5 of `A` exited immediately on Call-1 `429`), and on `copier-org__copier-2646`, `Best` stepped down at Turn 0 to `gpt-oss-20b:low` and crashed on malformed tool JSON (`0` calls completed), while `A` completed `20` valid calls (`$0.25120`) before hitting `20` RPD.

## Engineer Experience & Instant Off-Switch

Engineers see a one-line route banner per turn (`[route] t=0 -> model:effort | rule=... | stay=$... switch=$...`), inspectable history (`/route history`), JSONL decision traces (`traces/`), and an end-of-task USD receipt. **Routing turns off in one command:** run **`/route off`** inside Pi (or set `COPPERLINE_ROUTER_ENABLED=false` / `--no-extensions`).

## Risks, Weakest Evidence & Next Gate

- **Weakest confidence factor:** **Evidence** — `A` was truncated by Gemini Free Tier `20` RPD (`4/5` failed Call 1), `routed_subtask` (`subtaskCalls: 0`) and `P3` sensitive paths never triggered organically on `HELDOUT.md`, and `SwitchCostModel` underestimated real Gemini call costs by `2.002×` (Brier score `0.1012` across 4 scenarios in [`FAILURES.md`](FAILURES.md)).
- **Conditions to adopt broadly:** (1) provision billed Tier-1 Gemini keys + a non-Google Tier-3 fallback so `P5` escalations do not deadlock behind `P4b`; (2) block Turn-0 step-downs to `gpt-oss-20b`; (3) re-run `A` vs. `Best` unthrottled (`KNOWN_GAPS.md`).
