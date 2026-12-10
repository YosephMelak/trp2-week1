import type { DecisionEngine, EngineAdvice, PolicyConfig, SessionFeatures } from "../types.ts";

/**
 * Engine 1 (Required Non-LLM Engine): Deterministic feature scorer.
 * Completely unaware of policy floors, cost ceilings, or cache economics; outputs advice only.
 */
export class RuleScorerEngine implements DecisionEngine {
  readonly name = "rule-scorer";
  private readonly policy: PolicyConfig;

  constructor(policy: PolicyConfig) {
    this.policy = policy;
  }

  async suggest(features: SessionFeatures): Promise<EngineAdvice> {
    let difficultyScore = 0;
    const signalsUsed: string[] = [];

    // Failure & thrash pressure
    if (features.consecutiveFailures >= 2) {
      difficultyScore += 0.55;
      signalsUsed.push(`consecutiveFailures=${features.consecutiveFailures}`);
    } else if (features.consecutiveFailures === 1 || features.testFailureDetected) {
      difficultyScore += 0.35;
      signalsUsed.push("recentFailure");
    }

    if (features.editThrashCount >= 2) {
      difficultyScore += 0.45;
      signalsUsed.push(`editThrash=${features.editThrashCount}`);
    }

    if (features.stalledTurns >= 2) {
      difficultyScore += 0.25;
      signalsUsed.push(`stalledTurns=${features.stalledTurns}`);
    }

    // Context size & clean continuity
    if (features.prefixTokens > 12_000) {
      difficultyScore += 0.2;
      signalsUsed.push("largePrefix>12k");
    } else if (
      features.prefixTokens <= 1_350 &&
      features.consecutiveFailures === 0 &&
      !features.testFailureDetected &&
      features.editThrashCount === 0
    ) {
      difficultyScore -= 0.15;
    }

    if (features.cleanTurnsStreak >= 3) {
      difficultyScore -= 0.3;
      signalsUsed.push(`cleanStreak=${features.cleanTurnsStreak}`);
    }

    // Prompt complexity heuristics (keyword density only; policy floors enforce security)
    const lowerPrompt = features.promptPreview.toLowerCase();
    if (/\b(architect|concurrency|race condition|deadlock|refactor|security|migration|cryptograph)\b/.test(lowerPrompt)) {
      difficultyScore += 0.35;
      signalsUsed.push("complexKeywords");
    } else if (/\b(traceback|exception|typeerror|attributeerror|keyerror|valueerror|assertionerror|crash|crashes|regression|reproducer|stack trace|pytest|unittest)\b/.test(lowerPrompt)) {
      difficultyScore += 0.2;
      signalsUsed.push("bugDebugKeywords");
    } else if (/\b(typo|rename|docstring|comment|format|lint|readme)\b/.test(lowerPrompt) && features.turnIndex <= 1) {
      difficultyScore -= 0.2;
      signalsUsed.push("routineKeywords");
    }

    const clamped = Math.max(0, Math.min(1, 0.35 + difficultyScore));

    if (clamped >= 0.7) {
      return {
        engineName: this.name,
        suggestedModel: this.policy.routing.defaultPinnedModel,
        suggestedEffort: clamped >= 0.85 ? "high" : "medium",
        confidence: Number(clamped.toFixed(2)),
        rationale: `High complexity score (${clamped.toFixed(2)}): ${signalsUsed.join(", ") || "escalated tier"}`,
      };
    }

    if (clamped >= 0.3) {
      return {
        engineName: this.name,
        suggestedModel: this.policy.routing.initialModel,
        suggestedEffort: "medium",
        confidence: Number((1 - Math.abs(clamped - 0.5)).toFixed(2)),
        rationale: `Moderate complexity score (${clamped.toFixed(2)}): ${signalsUsed.join(", ") || "standard workhorse"}`,
      };
    }

    return {
      engineName: this.name,
      suggestedModel: this.policy.routing.subtaskDefaultModel,
      suggestedEffort: "low",
      confidence: Number((1 - clamped).toFixed(2)),
      rationale: `Low complexity score (${clamped.toFixed(2)}): ${signalsUsed.join(", ") || "routine scoped work"}`,
    };
  }
}
