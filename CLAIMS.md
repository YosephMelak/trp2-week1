# Claims (`CLAIMS.md`)

**Status:** final claims are pending the held-out `A`, `B`, and `Best` runs. This file will not claim a saving, accuracy result, latency result, or switch count before the run files exist.

## Claim format

Every claim will name:

- the claim in one sentence;
- the exact file or trace path that supports it;
- a calibrated confidence (`0..1`);
- a Confidence Statement: `Intent × Guiderails × Verification × Evidence`, naming the weakest term.

## Verified pre-held-out claims (Phase 0)

These are platform facts, not performance claims about the router:

| Claim | Evidence | Confidence | Confidence statement |
| :--- | :--- | :---: | :--- |
| Pi `1.8.0` applies `pi.setModel()` and `pi.setThinkingLevel()` on the next provider call in the same agent loop. | `runs/phase0/probes/switch-probe.jsonl` | 0.99 | Intent: verify mid-run switching. Guiderails: pinned `pi-sandbox:1.8.0`. Verification: `model_select` plus next `before_provider_request` payload. Evidence: saved JSONL. Weakest term: Evidence is a single local probe, not a held-out Harbor run. |
| A Groq → Gemini switch after a tool call can fail with `400 INVALID_ARGUMENT: missing thought_signature` in Pi `1.8.0`. | `runs/phase0/probes/cross-provider-probe.jsonl` | 0.98 | Intent: verify cross-provider switch loss. Guiderails: isolated container. Verification: provider error plus successful retries. Evidence: saved JSONL. Weakest term: one probe, one provider pair. |
| The real router plugin loads under the pinned Pi `1.8.0` image. | `runs/phase0/router-plugin-load.console.jsonl` | 0.95 | Intent: prove plugin load. Guiderails: pinned image. Verification: exit `0` and `[route]` receipt. Evidence: console JSONL. Weakest term: load proof, not a full Harbor task run. |

Performance claims will be added only after `RESULTS.md` is generated from `runs/` and `traces/`.
