# Copperline Pi Model Router (*The Routed Harness*)

**TRP2 Week 1:** A cache-aware, policy-governed model routing plugin for `@earendil-works/pi-coding-agent` (`1.8.0`), evaluated on `SWE-rebench` via `harbor` (`0.28.0`).

> **Status:** Phase 0 exit gate passed with real artifacts ([`runs/phase0/README.md`](runs/phase0/README.md)). Phase 1 policy/architecture gate is locked on paper: `POLICY.md` v`1.0.0`, `policy/copperline-policy.json`, `DESIGN.md` (≤ 2 pages), and `test/policy-parity.test.ts` (`5/5`). Phase 2 exit gate is closed: unit tests pass (`20/20`) and a real Docker/Harbor `RoutedPi` run is saved at [`runs/phase2/routed-smoke-phase2/`](runs/phase2/routed-smoke-phase2/result.json) (`1/1`, reward `1.0`, `0` exceptions). Residual gaps are disclosed in [`KNOWN_GAPS.md`](KNOWN_GAPS.md); the held-out `A`/`B`/`Best` sweep is Phase 5.

---

## Quick Start

### 1. One-Command Install into Pinned Pi (`1.8.0`)
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-pi-plugin.ps1
```
*(Linux/macOS inside container: `./scripts/install-pi-plugin.sh`)*

### 2. One-Command Harbor Run (`A`, `B`, or `Best`)
```powershell
# Phase 0 smoke task (real, saved evidence in runs/phase0/)
powershell -ExecutionPolicy Bypass -File .\scripts\run-harbor.ps1 -Config Best -TaskPath .\runs\phase0\harbor-task

# Held-out sweep (Phase 5; HELDOUT.md is filled with the shared held-out ids)
powershell -ExecutionPolicy Bypass -File .\scripts\run-harbor.ps1 -Config Best -TaskIdsFile HELDOUT.md
```

### 3. Run Unit Tests
```powershell
node --experimental-strip-types --test test/router.test.ts test/policy-parity.test.ts
```

---

## Pinned Platform

| Component | Pinned Version / Identifier |
| :--- | :--- |
| **Pi Coding Agent** | `@earendil-works/pi-coding-agent@1.8.0` |
| **Harbor** | `harbor==0.28.0` |
| **Harbor Pi Adapter** | `pi` (`harbor.agents.installed.pi:Pi`) |
| **Execution Environment** | Isolated Docker (`node:24-bookworm-slim` / Harbor task containers, `--env-file` only) |

---

## Repository Layout

- `POLICY.md` & [policy/copperline-policy.json](file:///d:/TRP/TRP_2%20Week%201/policy/copperline-policy.json) — Versioned `1.0.0` routing policy: allowed models/efforts, cost ceilings, latency target, sensitive-path floors, step-up/down/no-switch rules, and the non-bypassable floor invariant
- `DESIGN.md` — Module contracts, Level 1/2 routing contexts and costs, switch-cost math, switch losses, compaction handling, and Phase 0 empirical checks
- `HELDOUT.md`, `PREDICTIONS.md`, `RESULTS.md`, `FAILURES.md`, `CLAIMS.md`, `KNOWN_GAPS.md`, `MEMO.md` — Held-out list, frozen predictions, results, failures, claims, disclosed gaps, and final memo. Placeholders are clearly marked where Phase 5/6 data does not exist yet.
- `src/` — Pi plugin implementation (engines, policy engine, switch-cost model, signals, sub-task runner, tracer, `/route`)
- `scripts/` — Install, Harbor runner, results aggregator (`aggregate-results.py`), Brier scorer (`brier-score.py`), and Sim Hours precheck
- `interim/` — Sim Hours world, scenarios, `ADMISSION.md`, and `SOURCES.md` (Phase 3)
- `runs/phase0/` — Real Phase 0 evidence: pinned-image probes, Harbor smoke run, lint output, and the evidence index
- `runs/phase2/` — Real Phase 2 `RoutedPi` Harbor smoke: `1/1`, reward `1.0`, router JSONL trace + receipt
- `runs/` & `traces/` — Harbor evaluation runs (`A`, `B`, `Best`) and JSONL decision traces (Phase 5)
- `docker/pi-sandbox.Dockerfile`, `requirements.txt`, `requirements.lock.txt` — Reproducible sandbox image and Python environment

---

## Credits & Attribution

- **Pi Subagent Example** (`@earendil-works/pi-coding-agent/examples/extensions/subagent/`, MIT): Referenced for isolated child `pi` subprocess invocation patterns.
- **Pi Jev Router Example & `pi-jev-router@0.5.0`** (`examples/extensions/jev-router.ts` & `pi-jev-router` v0.5.0, MIT): Inspected for classifier-based complexity routing and session-state tracking patterns.
- **Decision engines, and Jev:** we did **not** use Jev. The two swappable engines are `rule-scorer` (no LLM: rules over session features) and `llm-classifier`, our own hosted engine, which asks a small model (`openai/gpt-oss-20b` on Groq, or `gemini-3.5-flash-lite` if only a Gemini key is set) for advice. Both are advice only; the policy engine decides. From `pi-jev-router` we took the idea of a classifier-style engine, not any code or the Jev model.
- All `src/` plugin modules (`PolicyEngine`, `SwitchCostModel`, `SignalTracker`, `DecisionEngine` implementations, `TraceLogger`, `/route`, receipts, and Level 2 spec-driven sub-task runner) and `policy/` specifications are original work.
