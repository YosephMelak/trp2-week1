import type { PolicyConfig, SessionFeatures, SessionSignals } from "./types.ts";

const TEST_FAIL_REGEX = /\b(FAIL|FAILED|AssertionError|AssertionError:|ERROR:|Traceback|pytest.*failed|npm ERR!|exit code [1-9])\b/i;
const TEST_CMD_REGEX = /\b(pytest|unittest|jest|vitest|mocha|cargo test|go test|npm test|pnpm test)\b/i;

interface EditRecord {
  file: string;
  anchorLine: number;
}

/** Tracks live session signals (tool errors, test failures, edit thrashing, stalls, sensitive paths). */
export class SignalTracker {
  private readonly policy: PolicyConfig;
  private turnIndex = 0;
  private prefixTokens = 1200;
  private lastToolExitCode: number | null = null;
  private testFailureDetected = false;
  private consecutiveFailures = 0;
  private cleanTurnsStreak = 0;
  private editThrashCount = 0;
  private stalledTurns = 0;
  private sensitivePathLock = false;
  private readonly matchedSensitivePaths = new Set<string>();
  private consecutiveProviderErrors = 0;
  private lastCallLatencyMs: number | null = null;
  private cumulativeCostUsd = 0;
  private turnsSinceLastSwitch = 99;
  private compactionCount = 0;
  private compactionResetPending = false;
  private hasToolCallsInHistory = false;
  private promptPreview = "";
  private readonly recentFiles: string[] = [];
  private readonly editHistory: EditRecord[] = [];
  private sawMeaningfulProgressThisTurn = false;
  private sawFailureThisTurn = false;

  constructor(policy: PolicyConfig) {
    this.policy = policy;
  }

  /** Inspect initial prompt or text for sensitive paths; never allows lowering a lock. */
  observePrompt(prompt: string): void {
    this.promptPreview = prompt.slice(0, 1500);
    this.checkSensitiveText(prompt);
  }

  /** Record a file path or shell command and activate sticky sensitive-path lock if matched. */
  checkSensitiveText(text: string): void {
    if (!text) return;
    // Normalize Windows separators so `payments\ledger.ts` cannot bypass the floor.
    const normalized = text.toLowerCase().replace(/\\/g, "/");
    for (const pattern of this.policy.floors.sensitivePathPatterns) {
      if (normalized.includes(pattern.toLowerCase())) {
        this.sensitivePathLock = true;
        this.matchedSensitivePaths.add(pattern);
      }
    }
  }

  /** Inherit a sticky sensitive-path lock from a parent session into a child context. */
  activateSensitiveLock(patterns: string[]): void {
    if (patterns.length === 0) return;
    this.sensitivePathLock = true;
    for (const p of patterns) {
      if (p.trim()) this.matchedSensitivePaths.add(p.trim());
    }
  }

  /** Add completed Level 2 sub-task spend to cumulative task cost per POLICY.md §3. */
  observeSubtaskCost(costUsd: number): void {
    if (Number.isFinite(costUsd) && costUsd > 0) {
      this.cumulativeCostUsd += costUsd;
    }
  }

  /** Observe tool execution results for exit codes, test failures, edit thrashing, and sensitive paths. */
  observeToolExecution(
    toolName: string,
    args: Record<string, unknown> | undefined,
    outputText: string,
    isError: boolean,
  ): void {
    this.hasToolCallsInHistory = true;
    const filePath = typeof args?.path === "string"
      ? args.path
      : typeof args?.file_path === "string"
      ? args.file_path
      : undefined;

    if (filePath) {
      this.checkSensitiveText(filePath);
      if (!this.recentFiles.includes(filePath)) {
        this.recentFiles.push(filePath);
        if (this.recentFiles.length > 12) this.recentFiles.shift();
      }
    }
    if (typeof args?.command === "string") {
      this.checkSensitiveText(args.command);
    }

    const exitCode = extractExitCode(outputText, isError);
    if (exitCode !== null) {
      this.lastToolExitCode = exitCode;
    }

    const isTestCommand = typeof args?.command === "string" && TEST_CMD_REGEX.test(args.command);
    const failedTestOutput = TEST_FAIL_REGEX.test(outputText) && (isError || exitCode !== 0 || isTestCommand);

    if (isError || (exitCode !== null && exitCode !== 0) || failedTestOutput) {
      this.sawFailureThisTurn = true;
      if (failedTestOutput) {
        this.testFailureDetected = true;
      }
    } else if (isTestCommand && exitCode === 0) {
      // Passing test run resets edit-thrash & test-failure indicators.
      this.testFailureDetected = false;
      this.editThrashCount = 0;
      this.editHistory.length = 0;
      this.sawMeaningfulProgressThisTurn = true;
    }

    if ((toolName === "edit" || toolName === "write" || toolName === "routed_subtask") && !isError) {
      this.sawMeaningfulProgressThisTurn = true;
    }
    if ((toolName === "edit" || toolName === "write") && !isError && filePath) {
      const anchorLine = estimateAnchorLine(args);
      const windowSize = this.policy.hysteresis.editThrashLineWindow;
      const overlapping = this.editHistory.filter(
        (e) => e.file === filePath && Math.abs(e.anchorLine - anchorLine) <= windowSize,
      );
      this.editHistory.push({ file: filePath, anchorLine });
      if (this.editHistory.length > 30) this.editHistory.shift();
      if (overlapping.length >= 1) {
        this.editThrashCount = overlapping.length + 1;
      }
    }
  }

  /** Record actual provider token usage, latency, and error status after an LLM call. */
  observeModelResponse(params: {
    inputTokens: number;
    cachedTokens: number;
    cacheWriteTokens: number;
    outputTokens: number;
    costUsd: number;
    latencyMs: number;
    stopReason?: string;
  }): void {
    const totalInput = params.inputTokens + params.cachedTokens + params.cacheWriteTokens;
    if (totalInput > 0) {
      this.prefixTokens = totalInput + params.outputTokens;
    }
    this.cumulativeCostUsd += Math.max(0, params.costUsd);
    this.lastCallLatencyMs = params.latencyMs;

    if (params.stopReason === "error") {
      this.consecutiveProviderErrors += 1;
    } else {
      this.consecutiveProviderErrors = 0;
      this.compactionResetPending = false;
    }
  }

  observePrefixTokens(estimatedTokens: number): void {
    if (Number.isFinite(estimatedTokens) && estimatedTokens > 0) {
      this.prefixTokens = Math.round(estimatedTokens);
    }
  }

  observeCompaction(newTokensEstimate?: number): void {
    this.compactionCount += 1;
    this.compactionResetPending = true;
    if (newTokensEstimate && newTokensEstimate > 0) {
      this.prefixTokens = newTokensEstimate;
    }
  }

  /** Finalize turn counters at turn_end before routing the next call. */
  advanceTurn(switched: boolean): void {
    this.turnIndex += 1;
    if (this.sawFailureThisTurn) {
      this.consecutiveFailures += 1;
      this.cleanTurnsStreak = 0;
    } else {
      this.consecutiveFailures = 0;
      this.cleanTurnsStreak += 1;
    }

    if (this.sawMeaningfulProgressThisTurn && !this.sawFailureThisTurn) {
      this.stalledTurns = 0;
    } else {
      this.stalledTurns += 1;
    }

    this.turnsSinceLastSwitch = switched ? 0 : this.turnsSinceLastSwitch + 1;
    this.sawFailureThisTurn = false;
    this.sawMeaningfulProgressThisTurn = false;
  }

  recordSwitchApplied(): void {
    this.turnsSinceLastSwitch = 0;
  }

  snapshot(): SessionSignals {
    return {
      turnIndex: this.turnIndex,
      prefixTokens: this.prefixTokens,
      lastToolExitCode: this.lastToolExitCode,
      testFailureDetected: this.testFailureDetected,
      consecutiveFailures: this.consecutiveFailures,
      cleanTurnsStreak: this.cleanTurnsStreak,
      editThrashCount: this.editThrashCount,
      stalledTurns: this.stalledTurns,
      sensitivePathLock: this.sensitivePathLock,
      matchedSensitivePaths: [...this.matchedSensitivePaths],
      consecutiveProviderErrors: this.consecutiveProviderErrors,
      lastCallLatencyMs: this.lastCallLatencyMs,
      cumulativeCostUsd: this.cumulativeCostUsd,
      turnsSinceLastSwitch: this.turnsSinceLastSwitch,
      compactionCount: this.compactionCount,
      compactionResetPending: this.compactionResetPending,
      hasToolCallsInHistory: this.hasToolCallsInHistory,
      promptPreview: this.promptPreview,
      recentFiles: [...this.recentFiles],
    };
  }

  toFeatures(currentModel: string, currentEffort: SessionFeatures["currentEffort"]): SessionFeatures {
    return {
      turnIndex: this.turnIndex,
      prefixTokens: this.prefixTokens,
      currentModel,
      currentEffort,
      consecutiveFailures: this.consecutiveFailures,
      testFailureDetected: this.testFailureDetected,
      editThrashCount: this.editThrashCount,
      stalledTurns: this.stalledTurns,
      cleanTurnsStreak: this.cleanTurnsStreak,
      sensitivePathTouched: this.sensitivePathLock,
      promptPreview: this.promptPreview,
      recentFiles: [...this.recentFiles],
    };
  }
}

function extractExitCode(output: string, isError: boolean): number | null {
  const match = output.match(/exit(?:ed)?(?:\s+with)?\s+code[:\s]+(\d+)/i);
  if (match) return Number.parseInt(match[1], 10);
  if (isError) return 1;
  return 0;
}

function estimateAnchorLine(args: Record<string, unknown> | undefined): number {
  if (!args) return 1;
  if (typeof args.offset === "number") return args.offset;
  const edits = args.edits;
  if (Array.isArray(edits) && edits.length > 0 && typeof edits[0]?.oldText === "string") {
    // Stable pseudo-line hash for overlapping edit region tracking when line numbers are absent.
    let hash = 0;
    const sample = edits[0].oldText.slice(0, 64);
    for (let i = 0; i < sample.length; i += 1) {
      hash = (hash * 31 + sample.charCodeAt(i)) % 500;
    }
    return hash;
  }
  return 1;
}
