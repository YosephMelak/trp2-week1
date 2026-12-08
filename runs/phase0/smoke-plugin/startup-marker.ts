/**
 * Phase 0 Harbor smoke plugin.
 *
 * Proves that a Pi extension is discovered, loaded, and executed inside a Harbor
 * task container. It writes a startup marker plus one record for each observed
 * lifecycle event to COPPERLINE_SMOKE_LOG (Harbor collects /logs/agent).
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const LOG = process.env.COPPERLINE_SMOKE_LOG || "/logs/agent/plugin-smoke-trace.jsonl";
const TASK = process.env.COPPERLINE_TASK_ID || "unknown-task";

function log(record: Record<string, unknown>): void {
  mkdirSync(dirname(LOG), { recursive: true });
  appendFileSync(LOG, `${JSON.stringify({ ts: new Date().toISOString(), task: TASK, ...record })}\n`, "utf8");
}

// This line runs as soon as Pi imports the extension, before any model request.
log({ event: "module_loaded", pid: process.pid, cwd: process.cwd(), piVersion: process.env.PI_VERSION ?? null });

export default function phase0SmokePlugin(pi: any) {
  log({ event: "extension_initialized" });

  pi.on("session_start", (event: any, ctx: any) => {
    log({
      event: "session_start",
      reason: event.reason ?? null,
      cwd: ctx.cwd,
      model: ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : null,
    });
  });

  pi.on("before_provider_request", (event: any, ctx: any) => {
    const payload = event.payload || {};
    log({
      event: "before_provider_request",
      model: ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : null,
      payloadModel: payload.model ?? payload.modelId ?? null,
      thinkingLevel: pi.getThinkingLevel ? pi.getThinkingLevel() : null,
    });
  });

  pi.on("message_end", (event: any) => {
    const message = event.message || {};
    if (message.role !== "assistant") return;
    log({
      event: "assistant_message_end",
      model: message.provider && message.model ? `${message.provider}/${message.model}` : null,
      stopReason: message.stopReason ?? null,
      usage: message.usage ?? null,
    });
  });

  pi.on("agent_settled", () => {
    log({ event: "agent_settled" });
  });
}
