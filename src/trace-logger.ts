import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { roundUsd, SwitchCostModel } from "./switch-cost.ts";
import type { DecisionTraceRecord, PolicyConfig, TaskReceipt, UsageSnapshot } from "./types.ts";

/** Writes one JSONL line per decision to traces/ and builds plain-English /route views & receipts. */
export class TraceLogger {
  private readonly traceFilePath: string;
  private readonly receiptFilePath: string | null;
  private readonly policy: PolicyConfig;
  private readonly records: DecisionTraceRecord[] = [];
  private readonly taskId: string;
  private readonly runId: string;
  private engineName: string;

  constructor(params: {
    policy: PolicyConfig;
    taskId: string;
    runId: string;
    engineName: string;
    traceDir?: string;
    receiptPath?: string;
  }) {
    this.policy = params.policy;
    this.taskId = params.taskId;
    this.runId = params.runId;
    this.engineName = params.engineName;

    const dir = params.traceDir ?? process.env.COPPERLINE_ROUTER_TRACE_DIR ?? resolve(process.cwd(), "traces");
    mkdirSync(dir, { recursive: true });
    this.traceFilePath = join(dir, `${this.runId}.jsonl`);
    this.receiptFilePath =
      params.receiptPath ?? process.env.COPPERLINE_ROUTER_RECEIPT_PATH ?? join(dir, `${this.runId}.receipt.json`);
  }

  setEngineName(name: string): void {
    this.engineName = name;
  }

  getTraceFilePath(): string {
    return this.traceFilePath;
  }

  getRecords(): readonly DecisionTraceRecord[] {
    return this.records;
  }

  /** Record a routing decision before or immediately as the call starts. */
  recordDecision(record: DecisionTraceRecord): void {
    this.records.push(record);
    appendFileSync(this.traceFilePath, JSON.stringify(record) + "\n", "utf8");
  }

  /** Attach actual usage to the latest call record of a turn (overwriting transient error retries). */
  attachUsageToLatest(level: "call" | "subtask", usage: UsageSnapshot): void {
    for (let i = this.records.length - 1; i >= 0; i -= 1) {
      const rec = this.records[i];
      if (rec.level === level && (rec.actualUsage === null || rec.actualUsage.stopReason === "error")) {
        rec.actualUsage = usage;
        this.flushAllRecords();
        return;
      }
    }
  }

  private flushAllRecords(): void {
    const content = this.records.map((r) => JSON.stringify(r)).join("\n") + (this.records.length > 0 ? "\n" : "");
    writeFileSync(this.traceFilePath, content, "utf8");
  }

  /** Stamp final task outcome across records, rewrite 1-line-per-decision JSONL, and persist receipt JSON. */
  finalize(outcome: "pass" | "fail" | "error" | "unknown", compactions: number): TaskReceipt {
    const traceOutcome = outcome === "unknown" ? "pass" : outcome;
    for (const rec of this.records) {
      rec.outcome = traceOutcome;
    }

    this.flushAllRecords();
    const receipt = this.buildReceipt(outcome, compactions);

    if (this.receiptFilePath) {
      mkdirSync(dirname(this.receiptFilePath), { recursive: true });
      writeFileSync(this.receiptFilePath, JSON.stringify(receipt, null, 2) + "\n", "utf8");
    }
    return receipt;
  }

  buildReceipt(outcome: "pass" | "fail" | "error" | "unknown", compactions: number): TaskReceipt {
    const modelMix: TaskReceipt["modelMix"] = {};
    let cachedInputTokens = 0;
    let uncachedInputTokens = 0;
    let cacheWriteTokens = 0;
    let outputTokens = 0;
    let actualCostUsd = 0;
    let switches = 0;
    let subtaskCalls = 0;
    const killSwitchOverrides: TaskReceipt["killSwitchOverrides"] = [];

    const configAModelKey = this.policy.routing.defaultPinnedModel;
    const configAModel = this.policy.models[configAModelKey];
    let estimatedConfigACostUsd = 0;

    for (const rec of this.records) {
      if (rec.economics.switched) switches += 1;
      if (rec.level === "subtask") subtaskCalls += 1;
      if (rec.policy.ruleFired === "P8_KILL_SWITCH_PINNED") {
        killSwitchOverrides.push({
          turnIndex: rec.turnIndex,
          level: rec.level,
          decision: rec.policy.decision,
          floorApplied: rec.policy.floorApplied,
          overridden: rec.policy.overridden,
        });
      }

      const u = rec.actualUsage;
      if (!u) continue;
      cachedInputTokens += u.cachedInputTokens;
      uncachedInputTokens += u.uncachedInputTokens;
      cacheWriteTokens += u.cacheWriteTokens;
      outputTokens += u.outputTokens;
      actualCostUsd += u.actualCostUsd;

      if (!modelMix[u.model]) {
        modelMix[u.model] = { calls: 0, costUsd: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0 };
      }
      modelMix[u.model].calls += 1;
      modelMix[u.model].costUsd = roundUsd(modelMix[u.model].costUsd + u.actualCostUsd);
      modelMix[u.model].inputTokens += u.uncachedInputTokens;
      modelMix[u.model].cachedTokens += u.cachedInputTokens;
      modelMix[u.model].outputTokens += u.outputTokens;

      // Counterfactual Config A estimate assuming frontier model would have had warm cache after turn 1
      if (configAModel) {
        const totalIn = u.uncachedInputTokens + u.cachedInputTokens + u.cacheWriteTokens;
        const estCached = rec.turnIndex > 0 && totalIn >= configAModel.cache.minTokens ? Math.round(totalIn * 0.7) : 0;
        const estUncached = totalIn - estCached;
        estimatedConfigACostUsd += SwitchCostModel.computeUsd(
          configAModel,
          estUncached,
          estCached,
          0,
          u.outputTokens,
        );
      }
    }

    const totalInputAll = cachedInputTokens + uncachedInputTokens + cacheWriteTokens;
    const cacheHitRate = totalInputAll > 0 ? Math.round((cachedInputTokens / totalInputAll) * 1000) / 1000 : 0;
    const roundedActual = roundUsd(actualCostUsd);
    const roundedEstA = roundUsd(estimatedConfigACostUsd);

    return {
      taskId: this.taskId,
      runId: this.runId,
      policyVersion: this.policy.version,
      engineName: this.engineName,
      totalCalls: this.records.length,
      subtaskCalls,
      switches,
      compactions,
      killSwitchOverrides,
      modelMix,
      totals: {
        cachedInputTokens,
        uncachedInputTokens,
        cacheWriteTokens,
        outputTokens,
        cacheHitRate,
        actualCostUsd: roundedActual,
        estimatedConfigACostUsd: roundedEstA,
        estimatedSavingsUsd: roundUsd(roundedEstA - roundedActual),
        estimatedCostNote: `ESTIMATE ONLY: Assumes Config A (${configAModelKey}) processed the same token volume with 70% implicit cache hit after turn 1.`,
      },
      outcome,
    };
  }

  /** Format short per-decision summary line for live session log / UI status. */
  static formatShortDecision(rec: DecisionTraceRecord): string {
    return `[route] t=${rec.turnIndex} (${rec.level}) -> ${rec.policy.decision} | rule=${rec.policy.ruleFired} | stay=$${rec.economics.stayEstimateUsd.toFixed(5)} switch=$${rec.economics.switchEstimateUsd.toFixed(5)}`;
  }

  /** Plain-English explanation for `/route` command. */
  formatRecentExplanation(limit = 5): string {
    if (this.records.length === 0) {
      return "No routing decisions recorded yet in this session.";
    }
    const recent = this.records.slice(-limit);
    const lines = [
      `Copperline Router (policy v${this.policy.version}, engine=${this.engineName}) — last ${recent.length} decision(s):`,
    ];
    for (const r of recent) {
      const actual = r.actualUsage
        ? `actual=$${r.actualUsage.actualCostUsd.toFixed(5)} (cached=${r.actualUsage.cachedInputTokens}, in=${r.actualUsage.uncachedInputTokens}, out=${r.actualUsage.outputTokens}, ${r.actualUsage.latencyMs}ms)`
        : "in-flight";
      lines.push(
        `- Turn ${r.turnIndex} [${r.level}]: Chose ${r.policy.decision} (rule: ${r.policy.ruleFired}). Engine ${r.engine.name} suggested ${r.engine.suggestedModel}:${r.engine.suggestedEffort} (conf=${r.engine.confidence}). Stay est=$${r.economics.stayEstimateUsd.toFixed(5)}, switch est=$${r.economics.switchEstimateUsd.toFixed(5)}, warm=${r.economics.cacheWarm}. Why: ${r.policy.reason}. [${actual}]`,
      );
    }
    return lines.join("\n");
  }

  /** Plain-English end-of-task receipt string. */
  static formatReceiptText(receipt: TaskReceipt): string {
    const mixLines = Object.entries(receipt.modelMix)
      .map(
        ([m, s]) =>
          `  - ${m}: ${s.calls} call(s), $${s.costUsd.toFixed(5)} (cached=${s.cachedTokens}, in=${s.inputTokens}, out=${s.outputTokens})`,
      )
      .join("\n");
    const p8Note =
      receipt.killSwitchOverrides && receipt.killSwitchOverrides.length > 0
        ? [
            `Kill-Switch Overrides (P8_KILL_SWITCH_PINNED): ${receipt.killSwitchOverrides.length} call(s) -> ${receipt.killSwitchOverrides
              .map((o) => `t=${o.turnIndex}[${o.level}]=${o.decision}(overridden=${o.overridden})`)
              .join(", ")}`,
          ]
        : [];
    return [
      `=== Copperline Task Receipt (${receipt.runId}) ===`,
      `Policy: v${receipt.policyVersion} | Engine: ${receipt.engineName} | Calls: ${receipt.totalCalls} (subtasks: ${receipt.subtaskCalls}) | Switches: ${receipt.switches} | Compactions: ${receipt.compactions}`,
      ...p8Note,
      `Model Mix:\n${mixLines || "  (no completed calls)"}`,
      `Cache Hit Rate: ${(receipt.totals.cacheHitRate * 100).toFixed(1)}% (cached=${receipt.totals.cachedInputTokens}, uncached=${receipt.totals.uncachedInputTokens}, out=${receipt.totals.outputTokens})`,
      `Actual Cost: $${receipt.totals.actualCostUsd.toFixed(5)}`,
      `Estimated Cost if Pinned to Config A: $${receipt.totals.estimatedConfigACostUsd.toFixed(5)} [ESTIMATE]`,
      `Estimated Savings vs. Config A: $${receipt.totals.estimatedSavingsUsd.toFixed(5)} (${receipt.totals.estimatedCostNote})`,
    ].join("\n");
  }
}
