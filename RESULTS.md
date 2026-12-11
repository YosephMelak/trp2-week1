# Held-Out Results (`RESULTS.md`)

**Status:** complete across all 5 shared tasks in [`HELDOUT.md`](HELDOUT.md) (`5` tasks × `3` configurations = `15` Harbor trials archived under `runs/`).

All aggregate metrics, token splits, latencies, wall-clock durations, and switch counts below are generated programmatically from saved `runs/` and `traces/` files via:

```bash
python scripts/aggregate-results.py --runs-root runs --heldout HELDOUT.md --out RESULTS.generated.md --sync-traces traces
```

**Held-out coverage (`HELDOUT.md` = 5 tasks):**
- **A (`PinnedPi`, `google/gemini-3.5-flash:medium`):** `5/5` (`complete` — `copier-org__copier-2646` executed 20 successful calls / `$0.25120` before socket/`429` at the `20` RPD Gemini Free Tier cap; the remaining 4 tasks immediately hit HTTP `429 RESOURCE_EXHAUSTED` on Call 1)
- **B (`PinnedPi`, `groq/openai/gpt-oss-20b:medium`):** `5/5` (`complete` — 4 tasks hit Groq `8,000 TPM` `429`; `pyinfra` hit `AgentTimeoutError`)
- **Best (`RoutedPi`, `rule-scorer`, policy `v1.1.0`):** `5/5` (`complete` — `1` passed, `4` failed; `59` JSONL decision records synced to `traces/`)

---

## Aggregate Comparison (`A`, `B`, `Best` on All 5 `HELDOUT.md` Tasks)

| Configuration | Tasks passed / total | Total cost (USD) | Cost per passed task (cached / uncached / output USD) | Cache hit rate | Median call latency | Median wall-clock | Switches |
| :--- | :---: | ---: | ---: | ---: | ---: | ---: | :---: |
| **A** — Pi pinned (`google/gemini-3.5-flash`) | `0/5` | `$0.25120` | `n/a` (`n/a` / `n/a` / `n/a`) | `61.8%` | `6,396 ms` | `166.1 s` | `0` |
| **B** — Pi pinned (`groq/openai/gpt-oss-20b`) | `0/5` | `$0.00524` | `n/a` (`n/a` / `n/a` / `n/a`) | `1.8%` | `500 ms` | `235.0 s` | `0` |
| **Best** — `RoutedPi` (`rule-scorer`, v`1.1.0`) | **`1/5`** | **`$0.21461`** | **`$0.21461` (`$0.03291` / `$0.09827` / `$0.08344`)** | **`77.0%`** | `5,951 ms` | `504.8 s` | `2` |

---

## Where `Best` Performed Worse Than `A`

- **Median wall-clock time:** `Best` **`504.8 s`** vs. `A` **`166.1 s`** (note that 4 of 5 `A` trials terminated quickly after hitting Gemini Free Tier `429` on Call 1, whereas `Best` ran multi-turn trajectories on `olofk`, `pyinfra`, `sigma67`, and timed out at `3227.7 s` on `nesquena`).
- **Per-task depth on `swe-rebench/copier-org__copier-2646`:** `Best` stepped down to `groq/openai/gpt-oss-20b:low` on Turn 0 (`P6_STEP_DOWN_APPROVED`), immediately failed Call 1 with `"Failed to parse tool call arguments as JSON"`, and produced `$0.00000` / `0` usable calls, whereas `A` ran 20 productive calls (`92,550` uncached, `149,437` cached, `9,995` output tokens, `$0.25120`) before hitting the `20` RPD ceiling.
- **Uncontrolled baseline Caveat:** Because `A` (`google/gemini-3.5-flash`) hit the Gemini Free Tier `20` RPD limit after task 1, `Best`'s `1/5` vs. `A`'s `0/5` pass edge **does not** prove higher capability than an unthrottled Tier-1 `google/gemini-3.5-flash` baseline; it demonstrates higher effective survivability under the available Free Tier quota (`google/gemini-3.5-flash-lite` had higher daily headroom than `3.5-flash`).

---

## Per-Task Breakdown

### Config A (`PinnedPi`, `google/gemini-3.5-flash:medium`)

| Task | Passed | Reward | Cost | Cached USD | Uncached USD | Output USD | Input tok | Cache tok | Output tok | Median call ms | Wall | Switches | Result file |
| :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: | :--- |
| `swe-rebench/copier-org__copier-2646` | no | `0.000` | `$0.25120` | `$0.02242` | `$0.13883` | `$0.08996` | `92,550` | `149,437` | `9,995` | `10,112 ms` | `545.5 s` | `0` | [`result.json`](runs/A/heldout-A/copier-org__copier-2646__4FbFCTc/result.json) |
| `swe-rebench/nesquena__hermes-webui-330_interface` | no | `0.000` | `$0.00000` | `$0.00000` | `$0.00000` | `$0.00000` | `0` | `0` | `0` | `1,273 ms` | `166.1 s` | `0` | [`result.json`](runs/A/heldout-A/nesquena__hermes-webui-330_inter__mWzUqiA/result.json) |
| `swe-rebench/olofk__fusesoc-776_interface` | no | `0.000` | `$0.00000` | `$0.00000` | `$0.00000` | `$0.00000` | `0` | `0` | `0` | `3,361 ms` | `185.0 s` | `0` | [`result.json`](runs/A/heldout-A/olofk__fusesoc-776_interface__MJvvkyb/result.json) |
| `swe-rebench/pyinfra-dev__pyinfra-1679_interface` | no | `0.000` | `$0.00000` | `$0.00000` | `$0.00000` | `$0.00000` | `0` | `0` | `0` | `1,001 ms` | `143.0 s` | `0` | [`result.json`](runs/A/heldout-A/pyinfra-dev__pyinfra-1679_interf__V7i29ff/result.json) |
| `swe-rebench/sigma67__ytmusicapi-909_interface` | no | `0.000` | `$0.00000` | `$0.00000` | `$0.00000` | `$0.00000` | `0` | `0` | `0` | `571 ms` | `143.4 s` | `0` | [`result.json`](runs/A/heldout-A/sigma67__ytmusicapi-909_interfac__nnhJDpp/result.json) |

### Config B (`PinnedPi`, `groq/openai/gpt-oss-20b:medium`)

| Task | Passed | Reward | Cost | Cached USD | Uncached USD | Output USD | Input tok | Cache tok | Output tok | Median call ms | Wall | Switches | Result file |
| :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: | :--- |
| `swe-rebench/copier-org__copier-2646` | no | `0.000` | `$0.00139` | `$0.00000` | `$0.00128` | `$0.00011` | `7,507` | `0` | `304` | `508 ms` | `235.0 s` | `0` | [`result.json`](runs/B/heldout-B/copier-org__copier-2646__eTcRXmL/result.json) |
| `swe-rebench/nesquena__hermes-webui-330_interface` | no | `0.000` | `$0.00125` | `$0.00005` | `$0.00115` | `$0.00006` | `6,768` | `512` | `158` | `480 ms` | `93.8 s` | `0` | [`result.json`](runs/B/heldout-B/nesquena__hermes-webui-330_inter__HYg6Fnv/result.json) |
| `swe-rebench/olofk__fusesoc-776_interface` | no | `0.000` | `$0.00090` | `$0.00000` | `$0.00085` | `$0.00004` | `5,029` | `0` | `121` | `678 ms` | `170.9 s` | `0` | [`result.json`](runs/B/heldout-B/olofk__fusesoc-776_interface__DXoz5te/result.json) |
| `swe-rebench/pyinfra-dev__pyinfra-1679_interface` | no | `0.000` | `$0.00042` | `$0.00000` | `$0.00032` | `$0.00010` | `1,884` | `0` | `276` | `788 ms` | `3,193.5 s` | `0` | [`result.json`](runs/B/heldout-B/pyinfra-dev__pyinfra-1679_interf__PvxH7a8/result.json) |
| `swe-rebench/sigma67__ytmusicapi-909_interface` | no | `0.000` | `$0.00129` | `$0.00000` | `$0.00123` | `$0.00006` | `7,220` | `0` | `161` | `502 ms` | `320.5 s` | `0` | [`result.json`](runs/B/heldout-B/sigma67__ytmusicapi-909_interfac__JWPeXBH/result.json) |

### Config Best (`RoutedPi`, `rule-scorer`, policy `v1.1.0`)

| Task | Passed | Reward | Cost | Cached USD | Uncached USD | Output USD | Input tok | Cache tok | Output tok | Median call ms | Wall | Switches | Result file |
| :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: | :--- |
| `swe-rebench/copier-org__copier-2646` | no | `0.000` | `$0.00000` | `$0.00000` | `$0.00000` | `$0.00000` | `0` | `0` | `0` | `1,527 ms` | `250.0 s` | `1` | [`result.json`](runs/Best/heldout-Best/copier-org__copier-2646__ag6TgRP/result.json) |
| `swe-rebench/nesquena__hermes-webui-330_interface` | no | `0.000` | `$0.00033` | `$0.00000` | `$0.00031` | `$0.00002` | `1,822` | `0` | `46` | `813 ms` | `3,227.7 s` | `1` | [`result.json`](runs/Best/heldout-Best/nesquena__hermes-webui-330_inter__zM4WwW7/result.json) |
| `swe-rebench/olofk__fusesoc-776_interface` | no | `0.000` | `$0.05259` | `$0.00489` | `$0.03049` | `$0.01721` | `101,632` | `163,025` | `6,885` | `2,958 ms` | `438.9 s` | `0` | [`result.json`](runs/Best/heldout-Best/olofk__fusesoc-776_interface__eQRThQB/result.json) |
| `swe-rebench/pyinfra-dev__pyinfra-1679_interface` | **yes** | **`1.000`** | `$0.12445` | `$0.01865` | `$0.04726` | `$0.05854` | `157,534` | `621,770` | `23,416` | `10,549 ms` | `593.6 s` | `0` | [`result.json`](runs/Best/heldout-Best/pyinfra-dev__pyinfra-1679_interf__CktCzPg/result.json) |
| `swe-rebench/sigma67__ytmusicapi-909_interface` | no | `0.000` | `$0.03724` | `$0.00937` | `$0.02021` | `$0.00767` | `67,357` | `312,177` | `3,067` | `4,518 ms` | `504.8 s` | `0` | [`result.json`](runs/Best/heldout-Best/sigma67__ytmusicapi-909_interfac__jDxJqLf/result.json) |

## Notes

- `Input tok` is **uncached** input tokens and `Cache tok` is **cached** input tokens parsed directly from `agent/pi.txt` (`message_end`), avoiding Harbor's `n_input_tokens` double-count (`uncached + cached`). Cache hit rate = `cache / (uncached + cache)`.
- Two aborted pre-fix infrastructure attempts (`runs/aborted/heldout-Best-401` due to Google `401 ACCOUNT_STATE_INVALID`, and `runs/aborted/heldout-A-no-env-key` due to `PinnedPi` missing `_PROVIDER_KEY_VARS` forwarding) are preserved in `runs/aborted/` outside `runs/A` and `runs/Best`.
