import { basename, join } from "node:path";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { AVAILABLE_ENGINES, createDecisionEngine } from "./engines/index.ts";
import { PolicyEngine } from "./policy-engine.ts";
import { loadPolicyConfig, resolvePolicyPath } from "./policy-loader.ts";
import { SignalTracker } from "./signals.ts";
import { runIsolatedSubtask } from "./subtask-runner.ts";
import { roundUsd, SwitchCostModel } from "./switch-cost.ts";
import { TraceLogger } from "./trace-logger.ts";
import type {
  DecisionEngine,
  DecisionTraceRecord,
  EffortLevel,
  PolicyConfig,
  PolicyDecision,
  SubtaskSpec,
  UsageSnapshot,
} from "./types.ts";

function modelKeyOf(provider: string | undefined, id: string | undefined): string | null {
  if (!provider || !id) return null;
  return `${provider}/${id}`;
}

function splitModelKey(key: string): { provider: string; id: string } {
  const idx = key.indexOf("/");
  if (idx <= 0) return { provider: "", id: key };
  return { provider: key.slice(0, idx), id: key.slice(idx + 1) };
}

function extractTextFromContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part: any) => (part?.type === "text" && typeof part.text === "string" ? part.text : ""))
    .filter(Boolean)
    .join("\n");
}

export default function copperlineRouterExtension(pi: ExtensionAPI) {
  const policy: PolicyConfig = loadPolicyConfig();
  const policyEngine = new PolicyEngine(policy);
  let costModel = new SwitchCostModel(policy);
  let signals = new SignalTracker(policy);

  const initialEngineName = process.env.COPPERLINE_ROUTER_ENGINE?.trim() || policy.routing.activeEngine;
  let engine: DecisionEngine = createDecisionEngine(initialEngineName, policy);

  let pinnedModelOverride: string | null = process.env.COPPERLINE_ROUTER_PIN?.trim() || null;
  let killSwitchActive =
    process.env.COPPERLINE_ROUTER_ENABLED === "false" ||
    Boolean(pinnedModelOverride) ||
    !policy.routing.enabledByDefault;

  let currentModelKey = policy.routing.initialModel;
  let currentEffort: EffortLevel = policy.routing.initialEffort;
  let callStartMs = Date.now();
  let traceLogger: TraceLogger | null = null;
  let latestOutcome: "pass" | "fail" | "error" | "unknown" = "unknown";
  let lastAssistantStopReason: string | undefined;

  function ensureTraceLogger(ctx: ExtensionContext): TraceLogger {
    if (traceLogger) return traceLogger;
    const taskId = process.env.COPPERLINE_TASK_ID?.trim() || basename(ctx.cwd) || "local-task";
    const runId =
      process.env.COPPERLINE_RUN_ID?.trim() ||
      `${taskId}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    traceLogger = new TraceLogger({
      policy,
      taskId,
      runId,
      engineName: engine.name,
    });
    return traceLogger;
  }

  async function applyModelAndEffort(
    ctx: ExtensionContext,
    targetModelKey: string,
    targetEffort: EffortLevel,
  ): Promise<boolean> {
    let applied = true;
    if (targetModelKey !== currentModelKey) {
      const { provider, id } = splitModelKey(targetModelKey);
      const found = ctx.modelRegistry.find(provider, id);
      if (!found) {
        console.error(`[copperline] model '${targetModelKey}' not found in Pi modelRegistry; keeping '${currentModelKey}'.`);
        applied = false;
      } else {
        const ok = await pi.setModel(found);
        if (ok) {
          currentModelKey = targetModelKey;
          signals.recordSwitchApplied();
        } else {
          console.error(`[copperline] pi.setModel('${targetModelKey}') returned false; keeping '${currentModelKey}'.`);
          applied = false;
        }
      }
    }
    if (targetEffort !== currentEffort) {
      pi.setThinkingLevel(targetEffort);
      currentEffort = pi.getThinkingLevel();
    }
    return applied;
  }

  async function runRoutingCycle(ctx: ExtensionContext, level: "call" | "subtask", promptOverride?: string): Promise<PolicyDecision> {
    const logger = ensureTraceLogger(ctx);
    const activeKey = modelKeyOf(ctx.model?.provider, ctx.model?.id) ?? currentModelKey;
    currentModelKey = policy.models[activeKey] ? activeKey : currentModelKey;
    currentEffort = pi.getThinkingLevel();

    const features = signals.toFeatures(currentModelKey, currentEffort);
    if (promptOverride) {
      features.promptPreview = promptOverride.slice(0, 1500);
    }

    const advice = await engine.suggest(features);
    const snap = signals.snapshot();
    const nowMs = Date.now();

    const decision = policyEngine.evaluate({
      advice,
      signals: snap,
      currentModel: currentModelKey,
      currentEffort,
      killSwitchActive,
      pinnedModelOverride,
      estimateForTarget: (targetModel, targetEffort) =>
        costModel.estimate(currentModelKey, currentEffort, targetModel, targetEffort, snap.prefixTokens, nowMs),
      nowMs,
    });

    const record: DecisionTraceRecord = {
      taskId: process.env.COPPERLINE_TASK_ID?.trim() || basename(ctx.cwd) || "local-task",
      runId: basename(logger.getTraceFilePath(), ".jsonl"),
      turnIndex: snap.turnIndex,
      level,
      timestamp: new Date(nowMs).toISOString(),
      engine: {
        name: advice.engineName,
        inputs: features,
        suggestedModel: advice.suggestedModel,
        suggestedEffort: advice.suggestedEffort,
        confidence: advice.confidence,
        rationale: advice.rationale,
      },
      policy: {
        version: policy.version,
        ruleFired: decision.ruleFired,
        floorApplied: decision.floorApplied,
        decision: `${decision.finalModel}:${decision.finalEffort}`,
        overridden: decision.overridden,
        rejected: decision.rejected,
        reason: decision.reason,
      },
      economics: {
        prefixTokens: decision.economics.prefixTokens,
        cacheWarm: decision.economics.cacheWarm,
        compactionReset: decision.economics.compactionReset,
        stayEstimateUsd: decision.economics.stayEstimateUsd,
        switchEstimateUsd: decision.economics.switchEstimateUsd,
        breakEvenTurns: decision.economics.breakEvenTurns,
        switched: decision.switched,
      },
      actualUsage: null,
      outcome: "pending",
    };

    if (decision.rejected) {
      logger.recordDecision(record);
      const message = `[copperline] policy rejected call (${decision.ruleFired}): ${decision.reason}`;
      console.error(message);
      if ((snap.sensitivePathLock || decision.ruleFired === "NO_MODEL_FITS_PREFIX") && typeof (ctx as any).abort === "function") {
        (ctx as any).abort();
      }
      throw new Error(message);
    }

    if (level === "call") {
      const applied = await applyModelAndEffort(ctx, decision.finalModel, decision.finalEffort);
      if (!applied) {
        record.policy.decision = `${currentModelKey}:${currentEffort}`;
        record.economics.switched = false;
        record.policy.reason = `${record.policy.reason}; [switch to ${decision.finalModel} not applied by Pi registry]`;
      }
    }

    logger.recordDecision(record);
    const shortLine = TraceLogger.formatShortDecision(record);
    if (ctx.hasUI) {
      ctx.ui.setStatus("copperline-router", `${record.policy.decision} (${decision.ruleFired})`);
    } else {
      console.error(shortLine);
    }
    return decision;
  }

  // --- Session Lifecycle ---

  pi.on("session_start", (_event, ctx) => {
    costModel = new SwitchCostModel(policy);
    signals = new SignalTracker(policy);
    const inherited = process.env.COPPERLINE_INHERITED_SENSITIVE_PATHS?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
    if (inherited.length > 0) {
      signals.activateSensitiveLock(inherited);
    }
    traceLogger = null;
    latestOutcome = "unknown";

    const active = modelKeyOf(ctx.model?.provider, ctx.model?.id);
    if (active && policy.models[active]) {
      currentModelKey = active;
    } else {
      currentModelKey = policy.routing.initialModel;
    }
    currentEffort = pi.getThinkingLevel();
    ensureTraceLogger(ctx);

    if (ctx.hasUI) {
      ctx.ui.setStatus("copperline-router", `router:${engine.name} (${killSwitchActive ? "PINNED" : "ON"})`);
    }
  });

  pi.on("before_agent_start", async (event, ctx) => {
    signals.observePrompt(event.prompt ?? "");
    const usage = ctx.getContextUsage();
    if (usage?.tokens) {
      signals.observePrefixTokens(usage.tokens);
    } else {
      const promptBytes = Buffer.byteLength(event.prompt ?? "", "utf8");
      signals.observePrefixTokens(Math.max(1200, Math.round(promptBytes / 4) + 1100));
    }
    await runRoutingCycle(ctx, "call", event.prompt);
    return undefined; // Never rewrite systemPrompt or front prefix
  });

  // Strictly read-only telemetry: NEVER mutate payload in Level 1 to preserve prompt caches.
  pi.on("before_provider_request", (event) => {
    callStartMs = Date.now();
    try {
      const approxBytes = Buffer.byteLength(JSON.stringify(event.payload), "utf8");
      const approxTokens = Math.round(approxBytes / 4);
      if (approxTokens > 0) {
        signals.observePrefixTokens(approxTokens);
      }
    } catch {
      // Best-effort prefix telemetry only
    }
    return undefined;
  });

  pi.on("tool_result", (event) => {
    const outputText = extractTextFromContent(event.content);
    signals.observeToolExecution(
      event.toolName,
      (event.input ?? {}) as Record<string, unknown>,
      outputText,
      Boolean(event.isError),
    );
    return undefined;
  });

  pi.on("message_end", (event, ctx) => {
    const msg = event.message as any;
    if (msg?.role !== "assistant") return;

    const modelKey = modelKeyOf(msg.provider, msg.model) ?? currentModelKey;
    const cfg = policy.models[modelKey];
    const u = msg.usage ?? {};
    const uncached = Number(u.input ?? 0);
    const cached = Number(u.cacheRead ?? 0);
    const cacheWrite = Number(u.cacheWrite ?? 0);
    const output = Number(u.output ?? 0);
    const actualCostUsd = cfg
      ? roundUsd(SwitchCostModel.computeUsd(cfg, uncached, cached, cacheWrite, output))
      : Number(u.cost?.total ?? 0);
    const latencyMs = typeof msg.durationMs === "number" ? msg.durationMs : Date.now() - callStartMs;

    const usageSnapshot: UsageSnapshot = {
      model: modelKey,
      effort: (msg.thinkingLevel as EffortLevel) ?? currentEffort,
      cachedInputTokens: cached,
      uncachedInputTokens: uncached,
      cacheWriteTokens: cacheWrite,
      outputTokens: output,
      actualCostUsd,
      latencyMs,
      stopReason: msg.stopReason,
    };

    if (msg.stopReason !== "error") {
      costModel.recordCall(modelKey, output);
    }
    lastAssistantStopReason = msg.stopReason;
    signals.observeModelResponse({
      inputTokens: uncached,
      cachedTokens: cached,
      cacheWriteTokens: cacheWrite,
      outputTokens: output,
      costUsd: actualCostUsd,
      latencyMs,
      stopReason: msg.stopReason,
    });
    ensureTraceLogger(ctx).attachUsageToLatest("call", usageSnapshot);
  });

  pi.on("session_compact", (event) => {
    costModel.recordCompaction();
    signals.observeCompaction(event.compactionEntry.tokensBefore);
  });

  pi.on("turn_end", async (event, ctx) => {
    const hasFollowupTools = Array.isArray(event.toolResults) && event.toolResults.length > 0;
    const lastUsage = ctx.getContextUsage();
    if (lastUsage?.tokens) {
      signals.observePrefixTokens(lastUsage.tokens);
    }

    const prevModel = currentModelKey;
    signals.advanceTurn(false);

    if (hasFollowupTools) {
      const decision = await runRoutingCycle(ctx, "call");
      if (decision.finalModel !== prevModel) {
        signals.recordSwitchApplied();
      }
    }
  });

  pi.on("agent_settled", (event, ctx) => {
    const logger = ensureTraceLogger(ctx);
    latestOutcome =
      event.aborted || lastAssistantStopReason === "error"
        ? "error"
        : signals.snapshot().testFailureDetected
        ? "fail"
        : "pass";
    const receipt = logger.finalize(latestOutcome, costModel.getCompactionCount());
    const receiptText = TraceLogger.formatReceiptText(receipt);

    const receiptTxtPath = join(
      process.env.COPPERLINE_ROUTER_TRACE_DIR ?? join(ctx.cwd, "traces"),
      `${receipt.runId}.receipt.txt`,
    );
    try {
      writeFileSync(receiptTxtPath, receiptText + "\n", "utf8");
    } catch {
      // Non-fatal if trace dir is read-only
    }

    if (ctx.hasUI) {
      ctx.ui.notify(receiptText, "info");
    } else {
      console.error("\n" + receiptText + "\n");
    }
  });

  // --- Level 2: Fresh-Context Spec-Driven Sub-Task Tool ---

  pi.registerTool({
    name: "routed_subtask",
    label: "Routed Sub-Task",
    description:
      "Delegate a scoped sub-task to a fresh Pi context using a concise written spec (instead of full parent history). Routed automatically to the cheapest policy-compliant model.",
    parameters: Type.Object({
      goal: Type.String({ description: "Clear objective for the isolated sub-task." }),
      relevantFiles: Type.Array(Type.String(), { description: "Paths of relevant files/symbols." }),
      constraints: Type.Array(Type.String(), { description: "Constraints or rules the sub-task must follow." }),
      verificationCommand: Type.String({ description: "Command to verify completion (or empty string)." }),
      expectedOutput: Type.String({ description: "Exact summary/artifact expected back." }),
    }),
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      if (process.env.COPPERLINE_ROUTER_CHILD === "1") {
        return {
          content: [{ type: "text", text: "Nested routed_subtask is disabled in a child session." }],
          details: { rejected: true, reason: "nested_subtask_disabled" },
          isError: true,
        };
      }
      const spec: SubtaskSpec = {
        goal: params.goal,
        relevantFiles: params.relevantFiles ?? [],
        constraints: params.constraints ?? [],
        verificationCommand: params.verificationCommand ?? "",
        expectedOutput: params.expectedOutput ?? "Concise summary of findings or edits and test output.",
      };

      const specText = [
        spec.goal,
        ...spec.relevantFiles,
        ...spec.constraints,
        spec.verificationCommand,
        spec.expectedOutput,
      ].join("\n");
      signals.checkSensitiveText(specText);
      const snap = signals.snapshot();

      // Fresh context = cold cache (~1,150-token Pi system/tool base + spec); isolate from parent tool-call history & transient failure streaks
      const specTokensEst = Math.max(1150, Math.round(Buffer.byteLength(specText, "utf8") / 4) + 1150);
      const subtaskFeatures = {
        ...signals.toFeatures(policy.routing.subtaskDefaultModel, policy.routing.subtaskDefaultEffort),
        turnIndex: 0,
        prefixTokens: specTokensEst,
        consecutiveFailures: 0,
        testFailureDetected: false,
        editThrashCount: 0,
        stalledTurns: 0,
        cleanTurnsStreak: policy.hysteresis.cleanTurnsForStepDown,
        promptPreview: spec.goal.slice(0, 1500),
        recentFiles: spec.relevantFiles,
      };
      const subtaskEngineAdvice = await engine.suggest(subtaskFeatures);

      const decision = policyEngine.evaluate({
        advice: subtaskEngineAdvice,
        signals: {
          ...snap,
          turnIndex: 0,
          prefixTokens: specTokensEst,
          lastToolExitCode: null,
          testFailureDetected: false,
          consecutiveFailures: 0,
          cleanTurnsStreak: policy.hysteresis.cleanTurnsForStepDown,
          editThrashCount: 0,
          stalledTurns: 0,
          consecutiveProviderErrors: 0,
          lastCallLatencyMs: null,
          turnsSinceLastSwitch: policy.hysteresis.minTurnsBetweenSwitches,
          compactionCount: 0,
          compactionResetPending: false,
          hasToolCallsInHistory: false,
          promptPreview: spec.goal.slice(0, 1500),
          recentFiles: spec.relevantFiles,
        },
        currentModel: policy.routing.subtaskDefaultModel,
        currentEffort: policy.routing.subtaskDefaultEffort,
        killSwitchActive,
        pinnedModelOverride,
        estimateForTarget: (targetModel, targetEffort) => {
          const coldModel = new SwitchCostModel(policy);
          return coldModel.estimate(
            policy.routing.subtaskDefaultModel,
            policy.routing.subtaskDefaultEffort,
            targetModel,
            targetEffort,
            specTokensEst,
          );
        },
        nowMs: Date.now(),
      });

      const logger = ensureTraceLogger(ctx);
      logger.recordDecision({
        taskId: process.env.COPPERLINE_TASK_ID?.trim() || basename(ctx.cwd) || "local-task",
        runId: basename(logger.getTraceFilePath(), ".jsonl"),
        turnIndex: snap.turnIndex,
        level: "subtask",
        timestamp: new Date().toISOString(),
        engine: {
          name: subtaskEngineAdvice.engineName,
          inputs: subtaskFeatures,
          suggestedModel: subtaskEngineAdvice.suggestedModel,
          suggestedEffort: subtaskEngineAdvice.suggestedEffort,
          confidence: subtaskEngineAdvice.confidence,
          rationale: subtaskEngineAdvice.rationale,
        },
        policy: {
          version: policy.version,
          ruleFired: decision.ruleFired,
          floorApplied: decision.floorApplied,
          decision: `${decision.finalModel}:${decision.finalEffort}`,
          overridden: decision.overridden,
          rejected: decision.rejected,
          reason: decision.reason,
        },
        economics: {
          prefixTokens: specTokensEst,
          cacheWarm: false,
          compactionReset: false,
          stayEstimateUsd: decision.economics.stayEstimateUsd,
          switchEstimateUsd: decision.economics.switchEstimateUsd,
          breakEvenTurns: decision.economics.breakEvenTurns,
          switched: decision.finalModel !== currentModelKey,
        },
        actualUsage: null,
        outcome: "pending",
      });

      if (decision.rejected) {
        return {
          content: [
            {
              type: "text",
              text: `[Subtask rejected by policy: ${decision.ruleFired}] ${decision.reason}`,
            },
          ],
          details: { ruleFired: decision.ruleFired, rejected: true },
          isError: true,
        };
      }

      const runRes = await runIsolatedSubtask({
        spec,
        modelKey: decision.finalModel,
        effort: decision.finalEffort,
        cwd: ctx.cwd,
        policy,
        extensionEntry: fileURLToPath(import.meta.url),
        policyPath: resolvePolicyPath(),
        inheritedSensitivePaths: snap.sensitivePathLock ? snap.matchedSensitivePaths : undefined,
        signal,
      });
      signals.observeSubtaskCost(runRes.usage.actualCostUsd);
      logger.attachUsageToLatest("subtask", runRes.usage);

      return {
        content: [
          {
            type: "text",
            text: `[Subtask ${runRes.status} on ${runRes.modelUsed} | cost=$${runRes.usage.actualCostUsd.toFixed(5)}]\n\n${runRes.output}`,
          },
        ],
        details: {
          modelUsed: runRes.modelUsed,
          usage: runRes.usage,
          ruleFired: decision.ruleFired,
        },
        isError: runRes.status !== "completed",
      };
    },
  });

  // --- Engineer Visibility & Kill Switch (/route) ---

  pi.registerCommand("route", {
    description: "Inspect routing decisions (/route), switch engines (/route engine <name>), or disable routing (/route off | /route pin <model> | /route on)",
    handler: async (args, ctx) => {
      const parts = args.trim().split(/\s+/).filter(Boolean);
      const sub = (parts[0] ?? "status").toLowerCase();
      const logger = ensureTraceLogger(ctx);

      if (sub === "off") {
        killSwitchActive = true;
        pinnedModelOverride = null;
        await applyModelAndEffort(ctx, policy.routing.defaultPinnedModel, policy.routing.defaultEffort);
        ctx.ui.notify(
          `Copperline routing OFF. Pinned to ${policy.routing.defaultPinnedModel}:${policy.routing.defaultEffort}.`,
          "info",
        );
        return;
      }

      if (sub === "pin") {
        const target = parts[1] ?? policy.routing.defaultPinnedModel;
        if (!policy.models[target]) {
          ctx.ui.notify(`Model '${target}' is not in policy allowlist.`, "error");
          return;
        }
        killSwitchActive = true;
        pinnedModelOverride = target;
        await applyModelAndEffort(ctx, target, policy.models[target].defaultEffort);
        ctx.ui.notify(`Copperline routing PINNED to ${target}:${policy.models[target].defaultEffort}.`, "info");
        return;
      }

      if (sub === "on") {
        killSwitchActive = false;
        pinnedModelOverride = null;
        ctx.ui.notify(`Copperline routing ON (engine=${engine.name}).`, "info");
        return;
      }

      if (sub === "engine") {
        const nextName = parts[1];
        if (!nextName) {
          ctx.ui.notify(`Active engine: ${engine.name}. Available: ${AVAILABLE_ENGINES.join(", ")}`, "info");
          return;
        }
        try {
          engine = createDecisionEngine(nextName, policy);
          logger.setEngineName(engine.name);
          ctx.ui.notify(`Swapped decision engine to '${engine.name}' (policy untouched).`, "info");
        } catch (err) {
          ctx.ui.notify(err instanceof Error ? err.message : String(err), "error");
        }
        return;
      }

      const snap = signals.snapshot();
      const statusHeader = [
        `Status: ${killSwitchActive ? `PINNED (${pinnedModelOverride ?? policy.routing.defaultPinnedModel})` : "ACTIVE"} | Model: ${currentModelKey}:${currentEffort} | Engine: ${engine.name}`,
        `Signals: failures=${snap.consecutiveFailures}, cleanStreak=${snap.cleanTurnsStreak}, thrash=${snap.editThrashCount}, stalled=${snap.stalledTurns}, sensitiveLock=${snap.sensitivePathLock}, compactions=${snap.compactionCount}, cost=$${snap.cumulativeCostUsd.toFixed(5)}`,
        "",
        logger.formatRecentExplanation(5),
      ].join("\n");
      ctx.ui.notify(statusHeader, "info");
    },
  });
}
