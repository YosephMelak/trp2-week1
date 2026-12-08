/**
 * Phase 0 probe: cross-provider switch (Groq -> Google) after a tool call.
 *
 * Starts on groq/openai/gpt-oss-20b, reads a file (creating a toolCall in history),
 * then switches to google/gemini-4-hydrogen and logs the next request's shape and
 * the provider response. The probe records whether the Groq thinking block is kept
 * in the Google `contents` payload and whether Gemini accepts the history.
 *
 * Evidence goes to $PHASE0_LOG (default /evidence/cross-provider-probe.jsonl).
 */
import { appendFileSync } from "node:fs";

const LOG = process.env.PHASE0_LOG || "/evidence/cross-provider-probe.jsonl";
const TARGET = process.env.PROBE_CROSS_TO || "google/gemini-4-hydrogen";

function modelKey(model: any): string | null {
  if (!model || !model.provider || !model.id) return null;
  return `${model.provider}/${model.id}`;
}

function log(record: Record<string, unknown>): void {
  appendFileSync(LOG, `${JSON.stringify({ ts: new Date().toISOString(), ...record })}\n`, "utf8");
}

function summarizePayload(payload: any) {
  const contents = Array.isArray(payload?.contents) ? payload.contents : [];
  let thinkingParts = 0;
  let thoughtSignatureParts = 0;
  let toolCallParts = 0;
  for (const content of contents) {
    const parts = Array.isArray(content?.parts) ? content.parts : [];
    for (const part of parts) {
      if (part && typeof part === "object") {
        if ("thinking" in part || part.thought === true) thinkingParts += 1;
        if ("thoughtSignature" in part || "thought_signature" in part) thoughtSignatureParts += 1;
        if ("functionCall" in part) toolCallParts += 1;
      }
    }
  }
  return {
    contentCount: contents.length,
    thinkingParts,
    thoughtSignatureParts,
    toolCallParts,
  };
}

export default function phase0CrossProviderProbe(pi: any) {
  let callIndex = 0;
  let switched = false;

  pi.on("session_start", (_event: any, ctx: any) => {
    log({ event: "session_start", model: modelKey(ctx.model) });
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
      payloadShape: summarizePayload(payload),
    });
  });

  pi.on("after_provider_response", (event: any) => {
    log({ event: "after_provider_response", callIndex, status: event.status, headers: event.headers });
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
      contentTypes: Array.isArray(message.content) ? message.content.map((block: any) => block?.type) : [],
    });
  });

  pi.on("model_select", (event: any) => {
    log({ event: "model_select", from: modelKey(event.previousModel), to: modelKey(event.model), source: event.source });
  });

  pi.on("turn_end", async (event: any, ctx: any) => {
    log({
      event: "turn_end",
      turnIndex: event.turnIndex,
      stopReason: event.message?.stopReason ?? null,
      toolResultCount: Array.isArray(event.toolResults) ? event.toolResults.length : 0,
    });

    if (event.turnIndex === 0 && !switched) {
      switched = true;
      const slash = TARGET.indexOf("/");
      const provider = TARGET.slice(0, slash);
      const id = TARGET.slice(slash + 1);
      const model = ctx.modelRegistry.find(provider, id);
      log({ event: "setModel_attempt", target: TARGET, found: Boolean(model) });
      if (model) {
        const ok = await pi.setModel(model);
        log({ event: "setModel_result", ok });
      }
    }

    if (event.message?.stopReason !== "stop" && event.message?.stopReason !== "toolUse") {
      log({ event: "stop_no_continuation", turnIndex: event.turnIndex, stopReason: event.message?.stopReason ?? null });
      return undefined;
    }

    if (event.turnIndex < 2) {
      try {
        pi.sendUserMessage(
          `Cross-provider probe continuation ${event.turnIndex + 1}: reply with one short sentence naming the current model.`,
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
