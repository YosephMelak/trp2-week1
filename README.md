# Copperline Pi Model Router (*The Routed Harness*)

**TRP2 Week 1:** A cache-aware, policy-governed model routing plugin for `@earendil-works/pi-coding-agent` (`1.8.0`), evaluated on `SWE-rebench` via `harbor` (`0.28.0`).

> **Status:** Phase 0 exit gate passed with real artifacts ([`runs/phase0/README.md`](runs/phase0/README.md)); Phase 2 MVP code complete (`spec-anchored`, unit tests `9/9`). Docker + Harbor `SmokePi` end-to-end check is passing (`1/1`, reward `1.0`); the real `RoutedPi` plugin loads in the pinned image, and its held-out Harbor sweep belongs to Phase 5.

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

# Held-out sweep (Phase 5; HELDOUT.md is created with the held-out ids)
powershell -ExecutionPolicy Bypass -File .\scripts\run-harbor.ps1 -Config Best -TaskIdsFile HELDOUT.md
```

### 3. Run Unit Tests
```powershell
node --experimental-strip-types --test test/router.test.ts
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

- `POLICY.md` & [policy/copperline-policy.json](file:///d:/TRP/TRP_2%20Week%201/policy/copperline-policy.json) — Versioned `1.0.0` routing policy & plain-English rules
- `DESIGN.md` — Module boundaries, switch-cost math, Level 1/2 routing, and Phase 0 empirical checks
- `src/` — Pi plugin implementation (Phase 2)
- `scripts/` — Install, Harbor runner, results aggregation, and Brier scoring scripts (Phase 2+)
- `interim/` — Sim Hours world, scenarios, `ADMISSION.md`, and `SOURCES.md` (Phase 3)
- `runs/phase0/` — Real Phase 0 evidence: pinned-image probes, Harbor smoke run, lint output, and the evidence index
- `runs/` & `traces/` — Harbor evaluation runs (`A`, `B`, `Best`) and JSONL decision traces (Phase 5)
- `docker/pi-sandbox.Dockerfile`, `requirements.txt`, `requirements.lock.txt` — Reproducible sandbox image and Python environment

---

## Credits & Attribution

- **Pi Subagent Example** (`@earendil-works/pi-coding-agent/examples/extensions/subagent/`, MIT): Referenced for isolated child `pi` subprocess invocation patterns.
- **Pi Jev Router Example & `pi-jev-router@0.5.0`** (`examples/extensions/jev-router.ts` & `pi-jev-router` v0.5.0, MIT): Inspected for classifier-based complexity routing and session-state tracking patterns.
- All `src/` plugin modules (`PolicyEngine`, `SwitchCostModel`, `SignalTracker`, `DecisionEngine` implementations, `TraceLogger`, `/route`, receipts, and Level 2 spec-driven sub-task runner) and `policy/` specifications are original work.
