import type {
  EffortLevel,
  ModelConfig,
  PolicyConfig,
  PolicyDecision,
  PolicyEvaluationInput,
} from "./types.ts";

/**
 * Deterministic policy evaluator implementing Rules P0-P8 of POLICY.md in strict precedence order.
 * Engine output is advice only and can never lower the selected model below an active policy floor.
 */
export class PolicyEngine {
  private readonly policy: PolicyConfig;

  constructor(policy: PolicyConfig) {
    this.policy = policy;
  }

  getConfig(): PolicyConfig {
    return this.policy;
  }

  private getAllowedModels(includeFallback = false): ModelConfig[] {
    return Object.entries(this.policy.models)
      .filter(([, cfg]) => includeFallback || cfg.primaryPool)
      .map(([key, cfg]) => ({ ...cfg, key } as ModelConfig & { key: string }));
  }

  private modelKey(cfg: ModelConfig): string {
    return `${cfg.provider}/${cfg.id}`;
  }

  private clampEffort(modelKey: string, requested: EffortLevel): EffortLevel {
    const cfg = this.policy.models[modelKey];
    if (!cfg) return this.policy.routing.defaultEffort;
    if (cfg.allowedEfforts.includes(requested)) return requested;
    return cfg.defaultEffort;
  }

  private pickModelForTier(
    minTier: 1 | 2 | 3,
    prefixTokens: number,
    preferCheapestWithinConstraints: boolean,
    includeFallback = false,
  ): string {
    const candidates = Object.entries(this.policy.models)
      .filter(([, cfg]) => (includeFallback || cfg.primaryPool) && cfg.tier >= minTier && cfg.maxPrefixTokens >= prefixTokens)
      .sort((a, b) =>
        preferCheapestWithinConstraints
          ? a[1].tier - b[1].tier || a[1].pricesPer1M.input - b[1].pricesPer1M.input
          : b[1].tier - a[1].tier,
      );
    if (candidates.length > 0) return candidates[0][0];

    // Fallback to any model fitting prefixTokens if no primaryPool model matched
    const anyFitting = Object.entries(this.policy.models)
      .filter(([, cfg]) => cfg.maxPrefixTokens >= prefixTokens)
      .sort((a, b) => b[1].tier - a[1].tier);
    return anyFitting[0]?.[0] ?? this.policy.routing.defaultPinnedModel;
  }

  private maxEffort(modelKey: string, a: EffortLevel, b: EffortLevel): EffortLevel {
    const order: EffortLevel[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
    const clampedA = this.clampEffort(modelKey, a);
    const clampedB = this.clampEffort(modelKey, b);
    return order.indexOf(clampedA) >= order.indexOf(clampedB) ? clampedA : clampedB;
  }

  evaluate(input: PolicyEvaluationInput): PolicyDecision {
    const {
      advice,
      signals,
      currentModel,
      currentEffort,
      killSwitchActive,
      pinnedModelOverride,
      estimateForTarget,
    } = input;

    const curCfg = this.policy.models[currentModel] ?? this.policy.models[this.policy.routing.defaultPinnedModel];
    const adviceModelKey = this.policy.models[advice.suggestedModel]
      ? advice.suggestedModel
      : this.policy.routing.initialModel;
    const adviceCfg = this.policy.models[adviceModelKey];
    const adviceEffort = this.clampEffort(adviceModelKey, advice.suggestedEffort);

    let candidateModel = adviceModelKey;
    let candidateEffort = adviceEffort;
    let ruleFired = "P0_ENGINE_ADVICE_ACCEPTED";
    let floorApplied = false;
    let overridden = false;
    let budgetWarning = signals.cumulativeCostUsd >= this.policy.budgets.softCeilingUsd;
    let budgetCeilingHit = signals.cumulativeCostUsd >= this.policy.budgets.hardCeilingUsd;
    const reasons: string[] = [];

    // 1. P8: Kill Switch / Pinned Override (Highest precedence)
    if (killSwitchActive) {
      const target =
        pinnedModelOverride && this.policy.models[pinnedModelOverride]
          ? pinnedModelOverride
          : this.policy.routing.defaultPinnedModel;
      const eff = this.policy.models[target].defaultEffort;
      const economics = estimateForTarget(target, eff);
      return {
        finalModel: target,
        finalEffort: eff,
        ruleFired: "P8_KILL_SWITCH_PINNED",
        floorApplied: true,
        overridden: target !== adviceModelKey || eff !== adviceEffort,
        switched: target !== currentModel,
        effortChanged: eff !== currentEffort,
        budgetWarning,
        budgetCeilingHit,
        reason: `Routing disabled via kill switch; pinned to ${target}:${eff}.`,
        economics,
      };
    }

    // Determine active minimum tier floor from sensitive paths + step-up signals
    let minTier: 1 | 2 | 3 = 1;
    let minEffort: EffortLevel = "low";

    // 2. P0 + P3: Sensitive Path Floor (Sticky Tier 3 lock)
    if (signals.sensitivePathLock) {
      minTier = Math.max(minTier, this.policy.floors.sensitiveMinTier) as 1 | 2 | 3;
      minEffort = this.policy.floors.sensitiveMinEffort;
      floorApplied = true;
      ruleFired = "P3_SENSITIVE_PATH_FLOOR";
      reasons.push(`Sensitive path lock active (${signals.matchedSensitivePaths.join(", ")})`);
    }

    // 3. P5: Step-Up Signals (Immediate escalation)
    if (
      this.policy.hysteresis.stepUpOnFailure &&
      (signals.consecutiveFailures > 0 || signals.testFailureDetected)
    ) {
      const targetStepUpTier: 1 | 2 | 3 =
        signals.consecutiveFailures >= this.policy.hysteresis.stepUpConsecutiveFailuresForFrontier
          ? 3
          : (Math.min(3, curCfg.tier + 1) as 1 | 2 | 3);
      if (targetStepUpTier > minTier) {
        minTier = targetStepUpTier;
        if (ruleFired === "P0_ENGINE_ADVICE_ACCEPTED") ruleFired = "P5a_STEP_UP_FAILURE";
      }
      reasons.push(`Failure signal (consecutiveFailures=${signals.consecutiveFailures}, testFail=${signals.testFailureDetected})`);
    }

    if (signals.editThrashCount >= this.policy.hysteresis.editThrashRepeatCount) {
      minTier = 3;
      if (ruleFired === "P0_ENGINE_ADVICE_ACCEPTED") ruleFired = "P5b_STEP_UP_EDIT_THRASH";
      reasons.push(`Edit thrash count ${signals.editThrashCount} >= ${this.policy.hysteresis.editThrashRepeatCount}`);
    }

    if (signals.stalledTurns >= this.policy.hysteresis.stalledTurnsThreshold) {
      const stallTier = Math.min(3, curCfg.tier + 1) as 1 | 2 | 3;
      if (stallTier > minTier) {
        minTier = stallTier;
        if (ruleFired === "P0_ENGINE_ADVICE_ACCEPTED") ruleFired = "P5c_STEP_UP_STALLED";
      }
      reasons.push(`Stalled turns ${signals.stalledTurns} >= ${this.policy.hysteresis.stalledTurnsThreshold}`);
    }

    // Enforce floor against engine advice (Security invariant P0)
    if (adviceCfg.tier < minTier || signals.prefixTokens > adviceCfg.maxPrefixTokens) {
      const reasonPrefix = signals.prefixTokens > adviceCfg.maxPrefixTokens;
      candidateModel = this.pickModelForTier(minTier, signals.prefixTokens, !signals.sensitivePathLock);
      candidateEffort = this.clampEffort(candidateModel, adviceEffort);
      overridden = true;
      if (reasonPrefix && ruleFired === "P0_ENGINE_ADVICE_ACCEPTED") {
        ruleFired = "P4_PREFIX_TPM_GUARDRAIL";
        reasons.push(`Prefix ${signals.prefixTokens} exceeds ${adviceModelKey} limit ${adviceCfg.maxPrefixTokens}`);
      }
    }

    if (signals.sensitivePathLock) {
      candidateEffort = this.maxEffort(candidateModel, candidateEffort, minEffort);
      if (candidateEffort !== adviceEffort) overridden = true;
    }

    // 4. P1: Hard Cost Ceiling (only if sensitivePathLock === false)
    if (budgetCeilingHit && !signals.sensitivePathLock) {
      const cheapestFitting = this.pickModelForTier(1, signals.prefixTokens, true);
      if (this.policy.models[cheapestFitting].tier < this.policy.models[candidateModel].tier) {
        candidateModel = cheapestFitting;
        candidateEffort = this.policy.models[cheapestFitting].defaultEffort;
        ruleFired = "P1_HARD_COST_CEILING";
        overridden = true;
        reasons.push(`Cumulative cost $${signals.cumulativeCostUsd.toFixed(4)} >= hard ceiling $${this.policy.budgets.hardCeilingUsd}`);
      }
    } else if (budgetWarning && !signals.sensitivePathLock && minTier < 3) {
      // Soft ceiling: prefer tier <= 2 when no Tier 3 signal requires frontier
      const candidateCfg = this.policy.models[candidateModel];
      if (candidateCfg.tier > 2) {
        candidateModel = this.pickModelForTier(2, signals.prefixTokens, true);
        candidateEffort = this.policy.models[candidateModel].defaultEffort;
        ruleFired = "P1_SOFT_COST_CEILING";
        overridden = true;
        reasons.push(`Soft ceiling $${this.policy.budgets.softCeilingUsd} reached`);
      }
    }

    // 5. P2: Provider-Health / Latency Fallback (respects sensitive floor)
    const providerUnhealthy =
      signals.consecutiveProviderErrors >= this.policy.budgets.providerErrorFallbackThreshold ||
      (signals.lastCallLatencyMs !== null && signals.lastCallLatencyMs > this.policy.budgets.slowCallThresholdMs);
    if (providerUnhealthy && candidateModel === currentModel) {
      if (signals.sensitivePathLock && this.policy.budgets.errorFallbackRespectsSensitiveFloor) {
        reasons.push("Provider slow/errored, but P3 sensitive lock prevents Tier 2 fallback");
      } else {
        const healthyFallback = Object.entries(this.policy.models).find(
          ([key, cfg]) => key !== currentModel && cfg.tier >= 2 && cfg.maxPrefixTokens >= signals.prefixTokens,
        );
        if (healthyFallback) {
          candidateModel = healthyFallback[0];
          candidateEffort = healthyFallback[1].defaultEffort;
          ruleFired = "P2_PROVIDER_HEALTH_FALLBACK";
          overridden = true;
          reasons.push(`Provider health fallback triggered (errors=${signals.consecutiveProviderErrors}, latencyMs=${signals.lastCallLatencyMs})`);
        }
      }
    }

    // 5b. P4b: Context-Integrity (thought_signature) Compatibility Guardrail
    // In Pi 1.8.0, switching INTO any google/* model mid-tool-loop fails with HTTP 400
    // because Pi strips thoughtSignature across model changes. Route to OpenAI-compatible
    // escalation (nvidia/mistralai/mistral-large-4-1t-a52b) or stay on currentModel instead.
    if (
      signals.hasToolCallsInHistory &&
      candidateModel !== currentModel &&
      candidateModel.startsWith("google/")
    ) {
      const curFitsPrefixNow = signals.prefixTokens <= curCfg.maxPrefixTokens;
      const curMeetsTierNow = curCfg.tier >= minTier;
      if (curFitsPrefixNow && curMeetsTierNow && !providerUnhealthy) {
        candidateModel = currentModel;
        candidateEffort = currentEffort;
        ruleFired = "P4b_THOUGHT_SIGNATURE_HOLD";
        overridden = true;
        reasons.push("Blocked mid-tool-loop switch into Google Gemini (thought_signature stripped on model change)");
      } else {
        const safeNonGoogle = Object.entries(this.policy.models)
          .filter(
            ([key, cfg]) =>
              !key.startsWith("google/") &&
              cfg.maxPrefixTokens >= signals.prefixTokens &&
              cfg.tier >= Math.min(2, minTier),
          )
          .sort((a, b) => b[1].tier - a[1].tier)[0];
        if (safeNonGoogle) {
          candidateModel = safeNonGoogle[0];
          candidateEffort = safeNonGoogle[1].defaultEffort;
          ruleFired = "P4b_THOUGHT_SIGNATURE_FALLBACK";
          overridden = true;
          reasons.push(`Avoided Google mid-tool-loop thought_signature error; routed to ${candidateModel}`);
        }
      }
    }

    // 6. P7 & P6: Step-Down Hysteresis, Cooldown, and Warm-Cache Payback Gate
    const targetCfg = this.policy.models[candidateModel];
    const isStepDown = targetCfg.tier < curCfg.tier;
    const isSameTierModelSwitch = targetCfg.tier === curCfg.tier && candidateModel !== currentModel;
    const isUnprovokedStepUp =
      targetCfg.tier > curCfg.tier &&
      minTier <= curCfg.tier &&
      signals.consecutiveFailures === 0 &&
      !signals.testFailureDetected &&
      signals.editThrashCount < this.policy.hysteresis.editThrashRepeatCount &&
      signals.stalledTurns < this.policy.hysteresis.stalledTurnsThreshold;
    const effortOnlyChange = candidateModel === currentModel && candidateEffort !== currentEffort;
    const curFitsPrefix = signals.prefixTokens <= curCfg.maxPrefixTokens;
    const curMeetsFloor = curCfg.tier >= minTier;

    if (
      (isStepDown || isSameTierModelSwitch || isUnprovokedStepUp || effortOnlyChange) &&
      curFitsPrefix &&
      curMeetsFloor &&
      !providerUnhealthy &&
      !budgetCeilingHit
    ) {
      const economics = estimateForTarget(candidateModel, candidateEffort);

      if (
        isStepDown &&
        signals.turnIndex > 0 &&
        signals.cleanTurnsStreak < this.policy.hysteresis.cleanTurnsForStepDown
      ) {
        candidateModel = currentModel;
        candidateEffort = currentEffort;
        ruleFired = "P6_HOLD_CLEAN_STREAK_REQUIRED";
        overridden = true;
        reasons.push(`Step-down blocked: cleanTurnsStreak ${signals.cleanTurnsStreak} < ${this.policy.hysteresis.cleanTurnsForStepDown}`);
      } else if (
        (isStepDown || isSameTierModelSwitch || isUnprovokedStepUp) &&
        signals.turnIndex > 0 &&
        signals.turnsSinceLastSwitch < this.policy.hysteresis.minTurnsBetweenSwitches
      ) {
        candidateModel = currentModel;
        candidateEffort = currentEffort;
        ruleFired = "P7c_COOLDOWN_HOLD";
        overridden = true;
        reasons.push(`Switch cooldown active (turnsSinceLastSwitch=${signals.turnsSinceLastSwitch} < ${this.policy.hysteresis.minTurnsBetweenSwitches})`);
      } else if (
        economics.cacheWarm &&
        economics.switchEstimateUsd > economics.stayEstimateUsd &&
        (economics.breakEvenTurns === null || economics.breakEvenTurns > this.policy.hysteresis.maxBreakEvenTurnsForWarmSwitch)
      ) {
        candidateModel = currentModel;
        candidateEffort = currentEffort;
        ruleFired = economics.effortChangeInvalidatesCache ? "P7b_EFFORT_CACHE_GATE_HOLD" : "P7a_WARM_CACHE_HOLD";
        overridden = true;
        reasons.push(
          `Warm cache hold: switch ($${economics.switchEstimateUsd.toFixed(5)}) > stay ($${economics.stayEstimateUsd.toFixed(5)}), breakEven=${economics.breakEvenTurns ?? "never"}`,
        );
      } else if (isStepDown && ruleFired === "P0_ENGINE_ADVICE_ACCEPTED") {
        ruleFired = "P6_STEP_DOWN_APPROVED";
      }
    }

    const finalEconomics = estimateForTarget(candidateModel, candidateEffort);
    return {
      finalModel: candidateModel,
      finalEffort: candidateEffort,
      ruleFired,
      floorApplied,
      overridden,
      switched: candidateModel !== currentModel,
      effortChanged: candidateEffort !== currentEffort,
      budgetWarning,
      budgetCeilingHit,
      reason: reasons.length > 0 ? reasons.join("; ") : advice.rationale,
      economics: finalEconomics,
    };
  }
}
