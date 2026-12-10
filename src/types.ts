export type EffortLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export interface ModelPricing {
  input: number;      // USD per 1M tokens
  cacheRead: number;  // USD per 1M tokens
  cacheWrite: number; // USD per 1M tokens
  output: number;     // USD per 1M tokens
}

export interface ModelCacheConfig {
  minTokens: number;
  ttlSec: number;
  effortChangeResetsCache: boolean;
}

export interface ModelConfig {
  provider: string;
  id: string;
  tier: 1 | 2 | 3;
  role: string;
  allowedEfforts: EffortLevel[];
  defaultEffort: EffortLevel;
  pricesPer1M: ModelPricing;
  cache: ModelCacheConfig;
  maxPrefixTokens: number;
  primaryPool: boolean;
}

export interface PolicyConfig {
  version: string;
  specLevel: string;
  organization: string;
  pinnedPlatform: {
    piPackage: string;
    piVersion: string;
    harborVersion: string;
    harborAgentAdapter: string;
  };
  routing: {
    enabledByDefault: boolean;
    activeEngine: string;
    defaultPinnedModel: string;
    defaultEffort: EffortLevel;
    initialModel: string;
    initialEffort: EffortLevel;
    subtaskDefaultModel: string;
    subtaskDefaultEffort: EffortLevel;
  };
  models: Record<string, ModelConfig>;
  budgets: {
    softCeilingUsd: number;
    hardCeilingUsd: number;
    targetLatencyMs: number;
    slowCallThresholdMs: number;
    providerErrorFallbackThreshold: number;
    errorFallbackRespectsSensitiveFloor: boolean;
  };
  rulePrecedence: string[];
  floors: {
    sensitivePathPatterns: string[];
    sensitiveMinTier: 1 | 2 | 3;
    sensitiveMinEffort: EffortLevel;
    stickySensitiveLock: boolean;
  };
  hysteresis: {
    stepUpOnFailure: boolean;
    stepUpConsecutiveFailuresForFrontier: number;
    editThrashRepeatCount: number;
    editThrashLineWindow: number;
    stalledTurnsThreshold: number;
    cleanTurnsForStepDown: number;
    minTurnsBetweenSwitches: number;
    maxBreakEvenTurnsForWarmSwitch: number;
    assumedOutputTokensPerTurn: number;
  };
}

export interface SessionSignals {
  turnIndex: number;
  prefixTokens: number;
  lastToolExitCode: number | null;
  testFailureDetected: boolean;
  consecutiveFailures: number;
  cleanTurnsStreak: number;
  editThrashCount: number;
  stalledTurns: number;
  sensitivePathLock: boolean;
  matchedSensitivePaths: string[];
  consecutiveProviderErrors: number;
  lastCallLatencyMs: number | null;
  cumulativeCostUsd: number;
  turnsSinceLastSwitch: number;
  compactionCount: number;
  compactionResetPending: boolean;
  hasToolCallsInHistory: boolean;
  promptPreview: string;
  recentFiles: string[];
}

export interface SessionFeatures {
  turnIndex: number;
  prefixTokens: number;
  currentModel: string;
  currentEffort: EffortLevel;
  consecutiveFailures: number;
  testFailureDetected: boolean;
  editThrashCount: number;
  stalledTurns: number;
  cleanTurnsStreak: number;
  sensitivePathTouched: boolean;
  promptPreview: string;
  recentFiles: string[];
}

export interface EngineAdvice {
  engineName: string;
  suggestedModel: string;
  suggestedEffort: EffortLevel;
  confidence: number;
  rationale: string;
  classifierTokens?: { input: number; output: number };
  latencyMs?: number;
}

export interface SwitchCostEstimate {
  currentModel: string;
  currentEffort: EffortLevel;
  targetModel: string;
  targetEffort: EffortLevel;
  prefixTokens: number;
  assumedOutputTokens: number;
  cacheWarm: boolean;
  compactionReset: boolean;
  effortChangeInvalidatesCache: boolean;
  stayEstimateUsd: number;
  switchEstimateUsd: number;
  stayWarmTurnUsd: number;
  targetWarmTurnUsd: number;
  breakEvenTurns: number | null;
}

export interface PolicyEvaluationInput {
  advice: EngineAdvice;
  signals: SessionSignals;
  currentModel: string;
  currentEffort: EffortLevel;
  killSwitchActive: boolean;
  pinnedModelOverride: string | null;
  estimateForTarget: (targetModel: string, targetEffort: EffortLevel) => SwitchCostEstimate;
  nowMs: number;
}

export interface PolicyDecision {
  finalModel: string;
  finalEffort: EffortLevel;
  ruleFired: string;
  floorApplied: boolean;
  overridden: boolean;
  /** True when policy refuses to send the call (no floor-compliant model or no model fits the prefix). */
  rejected: boolean;
  switched: boolean;
  effortChanged: boolean;
  budgetWarning: boolean;
  budgetCeilingHit: boolean;
  reason: string;
  economics: SwitchCostEstimate;
}

export interface UsageSnapshot {
  model: string;
  effort: EffortLevel;
  cachedInputTokens: number;
  uncachedInputTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  actualCostUsd: number;
  latencyMs: number;
  stopReason?: string;
}

export interface DecisionTraceRecord {
  taskId: string;
  runId: string;
  turnIndex: number;
  level: "call" | "subtask";
  timestamp: string;
  engine: {
    name: string;
    inputs: SessionFeatures;
    suggestedModel: string;
    suggestedEffort: EffortLevel;
    confidence: number;
    rationale: string;
  };
  policy: {
    version: string;
    ruleFired: string;
    floorApplied: boolean;
    decision: string;
    overridden: boolean;
    rejected?: boolean;
    reason: string;
  };
  economics: {
    prefixTokens: number;
    cacheWarm: boolean;
    compactionReset: boolean;
    stayEstimateUsd: number;
    switchEstimateUsd: number;
    breakEvenTurns: number | null;
    switched: boolean;
  };
  actualUsage: UsageSnapshot | null;
  outcome: "pending" | "pass" | "fail" | "error";
}

export interface SubtaskSpec {
  goal: string;
  relevantFiles: string[];
  constraints: string[];
  verificationCommand: string;
  expectedOutput: string;
}

export interface TaskReceipt {
  taskId: string;
  runId: string;
  policyVersion: string;
  engineName: string;
  totalCalls: number;
  subtaskCalls: number;
  switches: number;
  compactions: number;
  killSwitchOverrides: Array<{
    turnIndex: number;
    level: "call" | "subtask";
    decision: string;
    floorApplied: boolean;
    overridden: boolean;
  }>;
  modelMix: Record<string, { calls: number; costUsd: number; inputTokens: number; cachedTokens: number; outputTokens: number }>;
  totals: {
    cachedInputTokens: number;
    uncachedInputTokens: number;
    cacheWriteTokens: number;
    outputTokens: number;
    cacheHitRate: number;
    actualCostUsd: number;
    estimatedConfigACostUsd: number;
    estimatedSavingsUsd: number;
    estimatedCostNote: string;
  };
  outcome: "pass" | "fail" | "error" | "unknown";
}

export interface DecisionEngine {
  readonly name: string;
  suggest(features: SessionFeatures, signal?: AbortSignal): Promise<EngineAdvice>;
}
