import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { appendFileSync } from "node:fs";

export default function compactTriggerExtension(pi: ExtensionAPI) {
  let turn = 0;
  const log = (ev: Record<string, unknown>) => {
    appendFileSync(process.env.COMPACT_LOG || "/traces/compact-probe.jsonl", JSON.stringify({ ts: new Date().toISOString(), ...ev }) + "\n");
  };

  pi.on("session_compact", (event) => {
    log({ event: "session_compact", tokensBefore: event.compactionEntry.tokensBefore });
  });

  pi.on("turn_end", (_event, ctx) => {
    turn += 1;
    if (turn === 1) {
      pi.sendUserMessage("Second turn: reply with TURN_TWO and a 200-word summary of prompt caching.", { deliverAs: "followUp" });
    } else if (turn === 2) {
      log({ event: "calling_ctx_compact" });
      ctx.compact({
        customInstructions: "Keep a 1-line summary.",
        onComplete: () => {
          log({ event: "compact_complete" });
          pi.sendUserMessage("Third turn after compaction: reply with AFTER_COMPACT.", { deliverAs: "followUp" });
        },
        onError: (err) => {
          log({ event: "compact_error", error: err.message });
        },
      });
    }
  });
}
