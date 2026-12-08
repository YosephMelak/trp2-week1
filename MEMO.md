# Executive memo (`MEMO.md`)

**Status:** to be written in Phase 6, after the held-out `A`, `B`, and `Best` runs, and kept to one page. No performance result is claimed here yet.

The final memo will cover:

1. The problem in Copperline's terms: model cost and latency versus accuracy on real coding work.
2. What the router does: policy-governed, cache-aware routing at the per-call and fresh-context sub-task levels.
3. The evidence: held-out task pass counts, cost per passed task, cache hit rate, latency, and switch counts from `RESULTS.md`.
4. The trade-off: what routing saved, what it cost in accuracy or time, and the estimated cost of staying pinned to Config A.
5. The weakest confidence term and the open gaps in `KNOWN_GAPS.md`.
6. A recommendation: adopt, pilot, or reject, with the conditions that would change the answer.

Until `RESULTS.md` and `FAILURES.md` contain real run data, this file will not contain a recommendation or a savings figure.
