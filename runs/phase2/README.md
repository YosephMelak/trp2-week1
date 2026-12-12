# Phase 2 evidence: real `RoutedPi` Harbor run

This directory is the auditable record for the **Phase 2 exit gate**: the real
router plugin must load and route inside a Docker/Harbor task container, not just
pass local unit tests.

Phase 2 exit gate: *the plugin builds, loads, routes, and produces decision
records + a receipt in a real Harbor run; local unit tests pass.*

---

## 1. Run identity

| Item | Value |
| :--- | :--- |
| Date | `2026-12-08` |
| Agent | `scripts.harbor_routed_pi:RoutedPi` (subclass of `harbor.agents.installed.pi:Pi`) |
| Pi | `@earendil-works/pi-coding-agent@1.8.0` |
| Harbor | `0.28.0` |
| Task | local [`../phase0/harbor-task/`](../phase0/harbor-task/) (create `/app/smoke.txt` containing `OK`) |
| Job | `runs/phase2/routed-smoke-phase2/` |
| Trial | `harbor-task__ejVy3KB` |
| Engine | `rule-scorer` |
| Start model | `google/gemini-3.5-flash-lite` at `medium` |

## 2. Result (from `routed-smoke-phase2/result.json`)

| Metric | Value |
| :--- | ---: |
| Trials | `1` |
| Completed | `1` |
| Errors / exceptions | `0` |
| Reward | **`1.0`** |
| Input tokens | `2,578` |
| Cache-read tokens | `0` |
| Output tokens | `44` |
| Cost | **`$0.0004541`** |
| Total runtime | `3m 4s` |

Trial timings: environment setup `10:25:02–10:25:09Z`, agent setup
`10:25:09–10:27:50Z`, agent execution `10:27:50–10:27:57Z`, verifier
`10:27:59–10:28:01Z`. `reward_valid: true`.

## 3. The router actually ran

The decision trace has **two JSONL records**, both with `"rejected":false`:

| Turn | Engine advice | Policy rule | Final model:effort | Actual cost |
| :---: | :--- | :--- | :--- | ---: |
| 0 | `groq/openai/gpt-oss-20b:low` (conf `0.8`) | `P6_STEP_DOWN_APPROVED` (cold cache, turn 0) | `groq/openai/gpt-oss-20b:low` | `$0.000229` |
| 1 | `groq/openai/gpt-oss-20b:low` (conf `0.8`) | `P0_ENGINE_ADVICE_ACCEPTED` | `groq/openai/gpt-oss-20b:low` | `$0.000226` |

The live log shows the routing decisions in plain words:

```text
[route] t=0 (call) -> groq/openai/gpt-oss-20b:low | rule=P6_STEP_DOWN_APPROVED | stay=$0.00123 switch=$0.00033
[route] t=1 (call) -> groq/openai/gpt-oss-20b:low | rule=P0_ENGINE_ADVICE_ACCEPTED | stay=$0.00015 switch=$0.00015
```

The end-of-task receipt:

```text
=== Copperline Task Receipt (harbor-task__ejVy3KB) ===
Policy: v1.0.0 | Engine: rule-scorer | Calls: 2 (subtasks: 0) | Switches: 1 | Compactions: 0
Model Mix:
  - groq/openai/gpt-oss-20b: 2 call(s), $0.00046 (cached=0, in=2578, out=44)
Cache Hit Rate: 0.0% (cached=0, uncached=2578, out=44)
Actual Cost: $0.00046
Estimated Cost if Pinned to Config A: $0.00420 [ESTIMATE]
Estimated Savings vs. Config A: $0.00374 (ESTIMATE ONLY: ...)
```

This proves the plugin entry point, policy loader, rule-scorer engine,
`PolicyEngine`, `SwitchCostModel`, `TraceLogger`, and receipt renderer all load
and execute under the pinned Pi runtime inside Harbor.

## 4. Files

| Path | What it is |
| :--- | :--- |
| `routed-smoke-phase2/result.json` | job summary (reward, tokens, cost) |
| `routed-smoke-phase2/harbor-task__ejVy3KB/result.json` | trial detail (`reward_valid: true`) |
| `routed-smoke-phase2/harbor-task__ejVy3KB/agent/traces/harbor-task__ejVy3KB.jsonl` | 2 JSONL decision records |
| `routed-smoke-phase2/harbor-task__ejVy3KB/agent/traces/harbor-task__ejVy3KB.receipt.txt` | human-readable receipt |
| `routed-smoke-phase2/harbor-task__ejVy3KB/agent/receipt.json` | machine-readable receipt |
| `routed-smoke-phase2/harbor-task__ejVy3KB/agent/pi.txt` | raw Pi console/trajectory log |
| `routed-smoke-phase2/harbor-task__ejVy3KB/verifier/reward.txt` | `1` |

## 5. Reproduce

```powershell
$env:PYTHONPATH = (Resolve-Path '.').Path
$env:PYTHONIOENCODING = 'utf-8'
.venv\Scripts\harbor.exe run --env-file .env `
  --agent scripts.harbor_routed_pi:RoutedPi --ak version=1.8.0 `
  --model google/gemini-3.5-flash-lite --effort medium `
  --path "runs\phase0\harbor-task" --jobs-dir "runs\phase2" `
  --job-name routed-smoke-phase2 --n-concurrent 1 `
  --agent-setup-timeout-multiplier 3 --yes
```

Two non-fatal notes:

1. Harbor printed `LiteLLM could not resolve model 'google/gemini-3.5-flash-lite'; passing it unchanged to the agent.` The Pi adapter still ran the model; the trial completed with reward `1.0`.
2. PowerShell reported `Exited with code 1` because Harbor wrote that warning to stderr. The saved `result.json` is the authority: `n_errored_trials: 0`, `reward: 1.0`.
3. The Phase 0 verifier prints `plugin smoke trace: missing` because it looks for `plugin-smoke-trace.jsonl` from `SmokePi`; this run uses `RoutedPi` and writes `agent/traces/*.jsonl` instead. The verifier reward is based on `/app/smoke.txt` and is `1`.

## 6. What this does and does not prove

- **Proves:** the real router loads in Harbor, routes a live call, switches models
  (`switches: 1`), writes JSONL decisions and a receipt, and the task passes.
- **Does not prove (at Phase 2 time):** a live Level 2 `routed_subtask` child enforces the floor.
  The smoke task never calls the sub-task tool. That was the Phase 2 residual G7 gap
  recorded in [`../../KNOWN_GAPS.md`](../../KNOWN_GAPS.md), later closed in Phase 4 via
  [`../phase4/probes/subtask-traces/`](../phase4/probes/subtask-traces/) and
  [`../phase4/probes/sensitive-subtask-traces/`](../phase4/probes/sensitive-subtask-traces/).
- **Code version:** this run used the Phase 2 parity-fixed code (`rejected`
  appears in the trace), including the G1–G5/G7 fixes guarded by
  `test/router.test.ts`.
