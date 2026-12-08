import type { DecisionEngine, PolicyConfig } from "../types.ts";
import { LlmClassifierEngine } from "./llm-classifier.ts";
import { RuleScorerEngine } from "./rule-scorer.ts";

export const AVAILABLE_ENGINES = ["rule-scorer", "llm-classifier"] as const;
export type EngineName = (typeof AVAILABLE_ENGINES)[number];

/**
 * Factory to select and swap decision engines purely by name/config without modifying PolicyEngine.
 */
export function createDecisionEngine(name: string, policy: PolicyConfig): DecisionEngine {
  const normalized = name.trim().toLowerCase();
  if (normalized === "llm-classifier" || normalized === "hosted") {
    return new LlmClassifierEngine(policy);
  }
  if (normalized === "rule-scorer" || normalized === "non-llm" || normalized === "") {
    return new RuleScorerEngine(policy);
  }
  throw new Error(`Unknown decision engine '${name}'. Available: ${AVAILABLE_ENGINES.join(", ")}`);
}
