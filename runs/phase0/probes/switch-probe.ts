/**
 * Phase 0 probe: does pi.setModel() take effect on the very next provider call?
 *
 * Mount this directory at /evidence and run:
 *   pi -p --mode json --no-session \
 *      --provider groq --model openai/gpt-oss-20b \
 *      -e /evidence/switch-probe.ts \
 *      "Use the read tool on /workspace/probe-a.txt, then report its first line."
 *
 * The probe writes JSONL evidence to $PHASE0_LOG (default /evidence/switch-probe.jsonl).
 * No imports from the Pi package are used, so the file can load from any path.
 */
import { appendFileSync } from "node:fs";

const LOG = process.env.PHASE0_LOG || "/evidence/switch-probe.jsonl";
const TARGET = process.env.PROBE_SWITCH_TO || "groq/openai/gpt-oss-120b";
const TURNS = Number.parseInt(process.env.PROBE_TURNS || "3", 10);
const EFFORT_AFTER = Number.parseInt(process.env.PROBE_EFFORT_AFTER || "1", 10);

function modelKey(model: any): string | null {
  if (!model || !model.provider || !model.id) return null;
  return `${model.provider}/${model.id}`;
}

function log(record: Record<string, unknown>): void {
  appendFileSync(LOG, `${JSON.stringify({ ts: new Date().toISOString(), ...record })}\n`, "utf8");
}

export default function phase0SwitchProbe(pi: any) {
  let callIndex = 0;
  let switched = false;
  let effortChanged = false;

  pi.on("session_start", (_event: any, ctx: any) => {
    log({ event: "session_start", model: modelKey(ctx.model), cwd: ctx.cwd });
  });

  pi.on("before_provider_request", (event: any, ctx: any) => {
    callIndex += 1;
    const payload = event.payload || {};
    log({
      event: "before_provider_request",
      callIndex,
      ctxModel: modelKey(ctx.model),
      payloadModel: payload.model ?? payload.modelId ?? null,
      payloadTopLevelKeys: Object.keys(payload),
      thinkingLevel: pi.getThinkingLevel(),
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
      contentTypes: Array.isArray(message.content) ? message.content.map((block: any) => block?.type) : [],
    });
  });

  pi.on("model_select", (event: any) => {
    log({ event: "model_select", from: modelKey(event.previousModel), to: modelKey(event.model), source: event.source });
  });

  pi.on("thinking_level_select", (event: any) => {
    log({ event: "thinking_level_select", from: event.previousLevel, to: event.level });
  });

  pi.on("turn_end", async (event: any, ctx: any) => {
    log({
      event: "turn_end",
      turnIndex: event.turnIndex,
      stopReason: event.message?.stopReason ?? null,
      toolResultCount: Array.isArray(event.toolResults) ? event.toolResults.length : 0,
    });

    if (event.turnIndex === 0 && !switched && TARGET) {
      switched = true;
      const slash = TARGET.indexOf("/");
      const provider = TARGET.slice(0, slash);
      const id = TARGET.slice(slash + 1);
      const model = ctx.modelRegistry.find(provider, id);
      log({ event: "setModel_attempt", target: TARGET, provider, id, found: Boolean(model) });
      if (model) {
        const ok = await pi.setModel(model);
        log({ event: "setModel_result", ok, activeModel: modelKey(ctx.model) });
      }
    }

    if (event.turnIndex === EFFORT_AFTER && !effortChanged) {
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
          `Probe continuation ${event.turnIndex + 1}: reply with one short sentence that names the current model and thinking level.`,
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
