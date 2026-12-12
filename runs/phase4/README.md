# Phase 4 Evidence: Tuning, Calibration, Level 2 Probes & Pre-Freeze Audit

This directory indexes the Phase 4 live probes (`runs/phase4/probes/`), the `PinnedPi` runner check (`runs/phase4/pinned-smoke/`), and the non-held-out `SWE-rebench` tuning runs (`runs/tuning/`), executed on **2026-12-10** prior to freezing Policy `1.1.0` and `src/`.

## 1. Provider Liveness & Cache Calibration (`probes/`)

| File | What it tested | Observed result |
| :--- | :--- | :--- |
| `probes/hydrogen-liveness.console.jsonl` | `google/gemini-4-hydrogen` liveness | `503 UNAVAILABLE` across 4 attempts (same as Phase 0). Replaced in Policy `1.1.0` by `google/gemini-3.5-flash`. |
| `probes/nvidia-liveness.console.jsonl`, `probes/nvidia-tool-probe.console.jsonl` | `nvidia/mistralai/mistral-large-4-1t-a52b` liveness + `bash` tool + caching | Passed (`NVIDIA_OK` in `1,944 ms`; `unittest` `PASS`, call 2 hit `1,216` cached tokens out of `1,320`, `92.1%`). |
| `probes/cache-probe-flash-35.jsonl`, `probes/cache-probe-flash-36.jsonl` | `gemini-3.5-flash` and `gemini-3.6-flash` at `5.6K–6.7K` input tokens | `cacheRead: 0` on all 5 calls for both models. |
| `probes/cache-probe-flash-35-12k.jsonl` | `gemini-3.5-flash` at `10.8K–12.4K` input tokens | Call 2 hit `cacheRead: 8,860`; Call 3 dropped to `cacheRead: 0` within `300s` TTL without effort change. Set `cache.minTokens = 8192`. |

## 2. Live Level 2 `routed_subtask` & Engine Swap (`probes/`)

| Path | What it tested | Observed result |
| :--- | :--- | :--- |
| `probes/subtask-traces/` | Non-sensitive `routed_subtask` (`calc.py` + `test_calc.py`) | Child ran with `--extension /router/index.ts`, routed to `groq/openai/gpt-oss-20b:low`, wrote its own child trace/receipt, and preserved `parent.receipt.json`. |
| `probes/sensitive-subtask-traces/` | Parent reads `payments/ledger.py`, then calls `routed_subtask` on `calc.py` | Parent propagated `COPPERLINE_INHERITED_SENSITIVE_PATHS`; child `PolicyEngine` overrode `rule-scorer` via `P3_SENSITIVE_PATH_FLOOR` to `google/gemini-3.5-flash:medium`. Turn 2 hit the Gemini Free Tier `20 RPD` cap (`429`). |
| `probes/llm-classifier-traces/` | Engine swap via `COPPERLINE_ROUTER_ENGINE=llm-classifier` | Swapped with zero policy edits; classifier suggested `groq/openai/gpt-oss-20b:low` (`conf=0.99`), task passed in 2 calls (`587 ms`, `694 ms`). |
| `probes/compact-traces/` | Attempted live `ctx.compact()` under `--no-session` | Pi cancelled compaction (`"Compaction cancelled"`), disclosed in `KNOWN_GAPS.md` and subsequently resolved live via `pi --mode rpc --session-dir` in [`../phase6/context-probes/`](../phase6/context-probes/). |

## 3. Non-Held-Out `SWE-rebench` Tuning (`../tuning/`)

| Run | Policy / Tuning | Result | Metrics (`aggregate-results.py` / `calibrate-traces.py`) |
| :--- | :--- | :--- | :--- |
| `../tuning/tuning-freezegun-rule/` | Initial `1.1.0` (`stalledTurnsThreshold = 3`, pre-tuned `RuleScorerEngine`) | `1/1`, reward `1.0`, `0` exceptions | `$0.00164`, `46.8%` cache hit, `7,509 ms` median call, `3` switches; Turn 0 dropped to Groq and `stalledTurns=3` triggered `P5c` → `NO_FLOOR_COMPLIANT_MODEL` on Turns 3–6. |
| `../tuning/tuning-freezegun-rule-v2/` | Tuned `RuleScorerEngine` (`bugDebugKeywords`), `stalledTurnsThreshold = 5`, `flash-lite` `cache.minTokens = 4096` | `1/1`, reward `1.0`, `0` exceptions | `$0.05301`, `72.0%` cache hit (`237,686` cached / `92,613` uncached), `3,524 ms` median call, `0` switches, `warm_misses_above_min = 0`, `2.574×` median actual/estimate ratio. |
