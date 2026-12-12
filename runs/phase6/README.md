# Phase 6 Verification Evidence (`runs/phase6/context-probes/`)

Live Docker (`pi-sandbox:1.8.0`, Pi `@earendil-works/pi-coding-agent@1.8.0` in `--mode rpc` with `--session-dir`) verification of Level 1 prefix immutability and live `session_compact` cache reset under frozen Policy `1.1.0` (`src/index.ts`).

| File | What it records | Observed result |
| :--- | :--- | :--- |
| `context-probes/context-events.jsonl` | Read-only `before_provider_request` SHA-256 prefix digests + `session_compact` event | Pre-compaction calls 1–3 (`messageCount: 1, 3, 5`) keep identical `systemSha16 = 12ae32cb1ec02d01` and `firstMessageSha16 = 1471084a51572271`; `session_compact` fires at `tokensBefore: 5,938` (`firstKeptEntryId: 633220d2`). |
| `context-probes/phase6-compact-live.jsonl` | Router JSONL decision records (`4` turns) | Turns 1–2 warm (`cacheWarm: true`, `cachedInputTokens: 2,056` and `2,073`); Turn 3 post-compaction logs `compactionReset: true`, `cacheWarm: false`, `stayEstimateUsd: $0.001233`, `switchEstimateUsd: $0.000330`, `breakEvenTurns: 1`, `P6_STEP_DOWN_APPROVED` -> `groq/openai/gpt-oss-20b:low` (`$0.000160`). |
| `context-probes/compact-live.receipt.json` & `phase6-compact-live.receipt.txt` | End-of-task receipt | `totalCalls: 4`, `switches: 1`, **`compactions: 1`**, `cacheHitRate: 38.3%`, `actualCostUsd: $0.005409` (`outcome: "pass"`). |
