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
  ): string | null {
    const candidates = Object.entries(this.policy.models)
      .filter(([, cfg]) => (includeFallback || cfg.primaryPool) && cfg.tier >= minTier && cfg.maxPrefixTokens >= prefixTokens)
      .sort((a, b) =>
        preferCheapestWithinConstraints
          ? a[1].tier - b[1].tier || a[1].pricesPer1M.input - b[1].pricesPer1M.input
          : b[1].tier - a[1].tier,
      );
    // Never fall back to a model that violates the floor or the prefix cap.
    return candidates.length > 0 ? candidates[0][0] : null;
  }

  private anyModelFitsPrefix(prefixTokens: number): boolean {
    return Object.values(this.policy.models).some((cfg) => cfg.maxPrefixTokens >= prefixTokens);
  }

  private effortRank(e: EffortLevel): number {
    const order: EffortLevel[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
    return order.indexOf(e);
  }

  private maxEffort(modelKey: string, a: EffortLevel, b: EffortLevel): EffortLevel {
    const clampedA = this.clampEffort(modelKey, a);
    const clampedB = this.clampEffort(modelKey, b);
    return this.effortRank(clampedA) >= this.effortRank(clampedB) ? clampedA : clampedB;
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
        rejected: false,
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
          : signals.consecutiveFailures > 0
          ? (Math.min(3, curCfg.tier + 1) as 1 | 2 | 3)
          : curCfg.tier;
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
      const picked = this.pickModelForTier(minTier, signals.prefixTokens, !signals.sensitivePathLock);
      if (!picked) {
        const eff = this.clampEffort(currentModel, currentEffort);
        const fits = this.anyModelFitsPrefix(signals.prefixTokens);
        return {
          finalModel: currentModel,
          finalEffort: eff,
          ruleFired: fits ? "NO_FLOOR_COMPLIANT_MODEL" : "NO_MODEL_FITS_PREFIX",
          floorApplied: true,
          overridden: true,
          rejected: true,
          switched: false,
          effortChanged: false,
          budgetWarning,
          budgetCeilingHit,
          reason: fits
            ? `No allowed model satisfies the active Tier ${minTier} floor within the ${signals.prefixTokens}-token prefix cap.`
            : `No allowed model fits a ${signals.prefixTokens}-token prefix; policy refuses to send it.`,
          economics: estimateForTarget(currentModel, eff),
        };
      }
      candidateModel = picked;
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

    // 4. P1: Hard Cost Ceiling (never lowers an active P0/P3/P5 floor)
    if (budgetCeilingHit) {
      if (minTier > 1 || signals.sensitivePathLock) {
        ruleFired = "BUDGET_CEILING_OVERRIDDEN_BY_FLOOR";
        reasons.push(
          `Hard ceiling $${this.policy.budgets.hardCeilingUsd} reached but Tier ${minTier} floor is active; floor-compliant ${candidateModel} retained.`,
        );
      } else {
        const cheapestFitting = this.pickModelForTier(minTier, signals.prefixTokens, true);
        if (cheapestFitting && this.policy.models[cheapestFitting].tier < this.policy.models[candidateModel].tier) {
          candidateModel = cheapestFitting;
          candidateEffort = this.policy.models[cheapestFitting].defaultEffort;
          ruleFired = "P1_HARD_COST_CEILING";
          overridden = true;
          reasons.push(`Cumulative cost $${signals.cumulativeCostUsd.toFixed(4)} >= hard ceiling $${this.policy.budgets.hardCeilingUsd}`);
        }
      }
    } else if (budgetWarning && !signals.sensitivePathLock && minTier < 3) {
      // Soft ceiling: prefer tier <= 2 when no Tier 3 signal requires frontier
      const candidateCfg = this.policy.models[candidateModel];
      if (candidateCfg.tier > 2) {
        const softPick = this.pickModelForTier(Math.max(minTier, 2) as 1 | 2 | 3, signals.prefixTokens, true);
        if (softPick) {
          candidateModel = softPick;
          candidateEffort = this.policy.models[softPick].defaultEffort;
          ruleFired = "P1_SOFT_COST_CEILING";
          overridden = true;
          reasons.push(`Soft ceiling $${this.policy.budgets.softCeilingUsd} reached`);
        }
      }
    }

    // 5. P2: Provider-Health / Latency Fallback (different provider, respects floor)
    const providerUnhealthy =
      signals.consecutiveProviderErrors >= this.policy.budgets.providerErrorFallbackThreshold ||
      (signals.lastCallLatencyMs !== null && signals.lastCallLatencyMs > this.policy.budgets.slowCallThresholdMs);
    if (providerUnhealthy && candidateModel === currentModel) {
      if (signals.sensitivePathLock && this.policy.budgets.errorFallbackRespectsSensitiveFloor) {
        reasons.push("Provider slow/errored, but P3 sensitive lock prevents fallback");
      } else {
        const healthyFallback = Object.entries(this.policy.models)
          .filter(
            ([key, cfg]) =>
              key !== currentModel &&
              cfg.provider !== curCfg.provider &&
              cfg.tier >= minTier &&
              cfg.maxPrefixTokens >= signals.prefixTokens,
          )
          .sort((a, b) => a[1].tier - b[1].tier || a[1].pricesPer1M.input - b[1].pricesPer1M.input)[0];
        if (healthyFallback) {
          candidateModel = healthyFallback[0];
          candidateEffort = healthyFallback[1].defaultEffort;
          ruleFired = "P2_PROVIDER_HEALTH_FALLBACK";
          overridden = true;
          reasons.push(`Provider health fallback triggered (errors=${signals.consecutiveProviderErrors}, latencyMs=${signals.lastCallLatencyMs})`);
        } else {
          reasons.push(
            `Provider slow/errored but no different-provider model meets Tier ${minTier} and prefix ${signals.prefixTokens}; holding.`,
          );
        }
      }
    }

    // 5b. P4b: Context-Integrity (thought_signature) Compatibility Guardrail
    // In Pi 1.8.0, switching INTO any google/* model mid-tool-loop fails with HTTP 400
    // because Pi strips thoughtSignature across model changes. Never lower a floor:
    // hold only when the current model already satisfies it, otherwise reject rather
    // than route to a sub-floor non-Google fallback.
    if (
      signals.hasToolCallsInHistory &&
      candidateModel !== currentModel &&
      candidateModel.startsWith("google/")
    ) {
      const curFitsPrefixNow = signals.prefixTokens <= curCfg.maxPrefixTokens;
      const curMeetsTierNow = curCfg.tier >= minTier;
      const safeNonGoogle = Object.entries(this.policy.models)
        .filter(
          ([key, cfg]) =>
            !key.startsWith("google/") &&
            cfg.maxPrefixTokens >= signals.prefixTokens &&
            cfg.tier >= minTier,
        )
        .sort((a, b) => b[1].tier - a[1].tier || a[1].pricesPer1M.input - b[1].pricesPer1M.input)[0];

      if (curFitsPrefixNow && curMeetsTierNow && !providerUnhealthy) {
        candidateModel = currentModel;
        candidateEffort = currentEffort;
        ruleFired = "P4b_THOUGHT_SIGNATURE_HOLD";
        overridden = true;
        reasons.push("Blocked mid-tool-loop switch into Google Gemini (thought_signature stripped on model change); holding floor-compliant current model.");
      } else if (safeNonGoogle) {
        candidateModel = safeNonGoogle[0];
        candidateEffort = safeNonGoogle[1].defaultEffort;
        ruleFired = "P4b_THOUGHT_SIGNATURE_FALLBACK";
        overridden = true;
        reasons.push(`Avoided Google mid-tool-loop thought_signature error; routed to floor-compliant non-Google ${candidateModel}.`);
      } else if (curFitsPrefixNow && curMeetsTierNow) {
        candidateModel = currentModel;
        candidateEffort = currentEffort;
        ruleFired = "P4b_THOUGHT_SIGNATURE_HOLD";
        overridden = true;
        reasons.push("Provider unhealthy and no floor-compliant non-Google fallback; holding current model and requesting a context reset.");
      } else {
        const eff = this.clampEffort(currentModel, currentEffort);
        return {
          finalModel: currentModel,
          finalEffort: eff,
          ruleFired: "NO_FLOOR_COMPLIANT_MODEL",
          floorApplied: true,
          overridden: true,
          rejected: true,
          switched: false,
          effortChanged: false,
          budgetWarning,
          budgetCeilingHit,
          reason: `Mid-tool-loop switch cannot enter Google and no non-Google model meets Tier ${minTier}; policy rejects the call.`,
          economics: estimateForTarget(currentModel, eff),
        };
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
    const curMeetsFloor =
      curCfg.tier >= minTier &&
      (!signals.sensitivePathLock || this.effortRank(currentEffort) >= this.effortRank(minEffort));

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
      rejected: false,
      switched: candidateModel !== currentModel,
      effortChanged: candidateEffort !== currentEffort,
      budgetWarning,
      budgetCeilingHit,
      reason: reasons.length > 0 ? reasons.join("; ") : advice.rationale,
      economics: finalEconomics,
    };
  }
}
