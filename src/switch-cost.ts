import type { EffortLevel, ModelConfig, PolicyConfig, SwitchCostEstimate } from "./types.ts";

/** Computes pre-switch stay vs. switch cost estimates and reconciles actual provider usage. */
export class SwitchCostModel {
  private readonly policy: PolicyConfig;
  private readonly lastCallAtByKey = new Map<string, number>();
  private compactionCount = 0;
  private cacheInvalidatedByCompaction = false;
  private readonly outputWindow: number[] = [];

  constructor(policy: PolicyConfig) {
    this.policy = policy;
  }

  private cacheKey(modelKey: string): string {
    return modelKey;
  }

  /** Record a completed LLM call so subsequent turns know cache warmth and rolling output size. */
  recordCall(modelKey: string, outputTokens: number, nowMs: number = Date.now()): void {
    this.lastCallAtByKey.set(this.cacheKey(modelKey), nowMs);
    this.cacheInvalidatedByCompaction = false;
    if (Number.isFinite(outputTokens) && outputTokens > 0) {
      this.outputWindow.push(outputTokens);
      if (this.outputWindow.length > 8) {
        this.outputWindow.shift();
      }
    }
  }

  /** Treat every Pi compaction as an immediate prompt-cache reset across all models. */
  recordCompaction(): void {
    this.compactionCount += 1;
    this.cacheInvalidatedByCompaction = true;
    this.lastCallAtByKey.clear();
  }

  getCompactionCount(): number {
    return this.compactionCount;
  }

  isCompactionResetPending(): boolean {
    return this.cacheInvalidatedByCompaction;
  }

  /** Determine whether the current model's prompt cache is warm for the given prefix size. */
  isCacheWarm(modelKey: string, prefixTokens: number, nowMs: number = Date.now()): boolean {
    if (this.cacheInvalidatedByCompaction) return false;
    const model = this.policy.models[modelKey];
    if (!model) return false;
    if (prefixTokens < model.cache.minTokens) return false;
    const lastAt = this.lastCallAtByKey.get(this.cacheKey(modelKey));
    if (lastAt === undefined) return false;
    const elapsedSec = (nowMs - lastAt) / 1000;
    return elapsedSec <= model.cache.ttlSec;
  }

  private expectedOutputTokens(): number {
    if (this.outputWindow.length === 0) {
      return this.policy.hysteresis.assumedOutputTokensPerTurn;
    }
    const sorted = [...this.outputWindow].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return Math.max(100, Math.round(sorted[mid]));
  }

  /** Estimate cost in USD for one LLM call using per-1M token rates. */
  static computeUsd(
    model: ModelConfig,
    uncachedInputTokens: number,
    cachedInputTokens: number,
    cacheWriteTokens: number,
    outputTokens: number,
  ): number {
    const p = model.pricesPer1M;
    return (
      (uncachedInputTokens * p.input +
        cachedInputTokens * p.cacheRead +
        cacheWriteTokens * p.cacheWrite +
        outputTokens * p.output) /
      1_000_000
    );
  }

  /** Estimate stay vs. switch cost before making a routing decision. */
  estimate(
    currentModelKey: string,
    currentEffort: EffortLevel,
    targetModelKey: string,
    targetEffort: EffortLevel,
    prefixTokens: number,
    nowMs: number = Date.now(),
  ): SwitchCostEstimate {
    const cur = this.policy.models[currentModelKey];
    const tgt = this.policy.models[targetModelKey] ?? cur;
    const outputTokens = this.expectedOutputTokens();
    const safePrefix = Math.max(0, prefixTokens);
    const warmNow = this.isCacheWarm(currentModelKey, safePrefix, nowMs);
    const sameModel = currentModelKey === targetModelKey;
    const effortChanged = currentEffort !== targetEffort;
    const effortInvalidates = Boolean(sameModel && effortChanged && cur?.cache.effortChangeResetsCache);

    const stayReadRate = warmNow ? cur.pricesPer1M.cacheRead : cur.pricesPer1M.input;
    const stayEstimateUsd =
      (safePrefix * stayReadRate + outputTokens * cur.pricesPer1M.output) / 1_000_000;

    let switchEstimateUsd: number;
    if (sameModel && !effortInvalidates) {
      switchEstimateUsd = stayEstimateUsd;
    } else {
      const writeRate = tgt.pricesPer1M.cacheWrite > 0 ? tgt.pricesPer1M.cacheWrite : tgt.pricesPer1M.input;
      switchEstimateUsd =
        (safePrefix * writeRate + outputTokens * tgt.pricesPer1M.output) / 1_000_000;
    }

    const stayWarmTurnUsd =
      (safePrefix * (safePrefix >= cur.cache.minTokens ? cur.pricesPer1M.cacheRead : cur.pricesPer1M.input) +
        outputTokens * cur.pricesPer1M.output) /
      1_000_000;
    const targetWarmTurnUsd =
      (safePrefix * (safePrefix >= tgt.cache.minTokens ? tgt.pricesPer1M.cacheRead : tgt.pricesPer1M.input) +
        outputTokens * tgt.pricesPer1M.output) /
      1_000_000;

    let breakEvenTurns: number | null = null;
    if (sameModel && !effortInvalidates) {
      breakEvenTurns = 0;
    } else if (switchEstimateUsd <= stayEstimateUsd) {
      breakEvenTurns = 1;
    } else if (stayWarmTurnUsd > targetWarmTurnUsd) {
      const perTurnSaving = stayWarmTurnUsd - targetWarmTurnUsd;
      const upfrontPenalty = switchEstimateUsd - stayEstimateUsd;
      breakEvenTurns = Math.ceil(upfrontPenalty / perTurnSaving) + 1;
    }

    return {
      currentModel: currentModelKey,
      currentEffort,
      targetModel: targetModelKey,
      targetEffort,
      prefixTokens: safePrefix,
      assumedOutputTokens: outputTokens,
      cacheWarm: warmNow,
      compactionReset: this.cacheInvalidatedByCompaction,
      effortChangeInvalidatesCache: effortInvalidates,
      stayEstimateUsd: roundUsd(stayEstimateUsd),
      switchEstimateUsd: roundUsd(switchEstimateUsd),
      stayWarmTurnUsd: roundUsd(stayWarmTurnUsd),
      targetWarmTurnUsd: roundUsd(targetWarmTurnUsd),
      breakEvenTurns,
    };
  }
}

export function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}
