/**
 * Phase 0 probe: warm prompt-cache reads and the effect of a thinking-level change.
 *
 * Run with a >4K-token appended system prompt so Gemini's implicit cache threshold is met:
 *   pi -p --mode json --no-session \
 *      --provider google --model gemini-4-hydrogen --thinking medium \
 *      --append-system-prompt /evidence/cache-padding.txt \
 *      -e /evidence/cache-probe.ts \
 *      "Reply with one short sentence about caching."
 *
 * The probe forces five sequential turns, keeps the model fixed, and changes thinking
 * medium -> high after turn 2. Evidence goes to $PHASE0_LOG.
 */
import { appendFileSync } from "node:fs";

const LOG = process.env.PHASE0_LOG || "/evidence/cache-probe.jsonl";
const TURNS = Number.parseInt(process.env.PROBE_TURNS || "5", 10);
const EFFORT_TURN = Number.parseInt(process.env.PROBE_EFFORT_TURN || "2", 10);

function modelKey(model: any): string | null {
  if (!model || !model.provider || !model.id) return null;
  return `${model.provider}/${model.id}`;
}

function log(record: Record<string, unknown>): void {
  appendFileSync(LOG, `${JSON.stringify({ ts: new Date().toISOString(), ...record })}\n`, "utf8");
}

export default function phase0CacheProbe(pi: any) {
  let callIndex = 0;
  let effortChanged = false;

  pi.on("session_start", (_event: any, ctx: any) => {
    log({ event: "session_start", model: modelKey(ctx.model), thinkingLevel: pi.getThinkingLevel() });
  });

  pi.on("before_provider_request", (event: any, ctx: any) => {
    callIndex += 1;
    const payload = event.payload || {};
    log({
      event: "before_provider_request",
      callIndex,
      ctxModel: modelKey(ctx.model),
      payloadModel: payload.model ?? payload.modelId ?? null,
      thinkingLevel: pi.getThinkingLevel(),
      payloadTopLevelKeys: Object.keys(payload),
    });
  });

  pi.on("after_provider_response", (event: any) => {
    log({ event: "after_provider_response", callIndex, status: event.status });
  });

  pi.on("message_end", (event: any) => {
    const message = event.message || {};
    if (message.role !== "assistant") return;
    log({
      event: "assistant_message_end",
      callIndex,
      model: message.provider && message.model ? `${message.provider}/${message.model}` : null,
      stopReason: message.stopReason,
      errorMessage: message.errorMessage ?? null,
      usage: message.usage ?? null,
    });
  });

  pi.on("thinking_level_select", (event: any) => {
    log({ event: "thinking_level_select", from: event.previousLevel, to: event.level });
  });

  pi.on("turn_end", async (event: any) => {
    log({
      event: "turn_end",
      turnIndex: event.turnIndex,
      stopReason: event.message?.stopReason ?? null,
      toolResultCount: Array.isArray(event.toolResults) ? event.toolResults.length : 0,
    });

    if (event.turnIndex === EFFORT_TURN && !effortChanged) {
      effortChanged = true;
      pi.setThinkingLevel("high");
      log({ event: "setThinkingLevel_result", level: pi.getThinkingLevel() });
    }

    if (event.message?.stopReason !== "stop" && event.message?.stopReason !== "toolUse") {
      log({ event: "stop_no_continuation", turnIndex: event.turnIndex, stopReason: event.message?.stopReason ?? null });
      return undefined;
    }

    if (event.turnIndex < TURNS - 1) {
      try {
        pi.sendUserMessage(
          `Cache probe continuation ${event.turnIndex + 1}: reply with one short sentence about prompt caching.`,
          { deliverAs: "followUp" },
        );
        log({ event: "sendUserMessage_queued", afterTurn: event.turnIndex });
      } catch (error: any) {
        log({ event: "sendUserMessage_error", afterTurn: event.turnIndex, error: String(error) });
      }
    }
    return undefined;
  });
}
