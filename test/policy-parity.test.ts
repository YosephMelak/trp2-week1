import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { loadPolicyConfig } from "../src/policy-loader.ts";

const repoRoot = process.cwd();
const policy = loadPolicyConfig();
const policyMd = readFileSync(join(repoRoot, "POLICY.md"), "utf8");
const designMd = readFileSync(join(repoRoot, "DESIGN.md"), "utf8");
const rawPolicy = JSON.parse(readFileSync(join(repoRoot, "policy", "copperline-policy.json"), "utf8"));

test("Phase 1 repository layout contains every source-required root file and script", () => {
  const required = [
    "README.md",
    "DESIGN.md",
    "POLICY.md",
    "HELDOUT.md",
    "PREDICTIONS.md",
    "RESULTS.md",
    "FAILURES.md",
    "CLAIMS.md",
    "KNOWN_GAPS.md",
    "MEMO.md",
    "policy/copperline-policy.json",
    "src/types.ts",
    "src/policy-engine.ts",
    "scripts/aggregate-results.py",
    "scripts/brier-score.py",
    "scripts/install-pi-plugin.ps1",
    "scripts/run-harbor.ps1",
    "interim/ADMISSION.md",
    "interim/SOURCES.md",
    "interim/world/world.yaml",
  ];
  for (const relative of required) {
    assert.ok(existsSync(join(repoRoot, relative)), `missing Phase 1 repo artifact: ${relative}`);
  }
});

test("POLICY.md and the versioned JSON agree on version, spec level, models, budgets, floors, and hysteresis", () => {
  assert.equal(policy.version, "1.1.0");
  assert.equal(rawPolicy.version, policy.version);
  assert.equal(policy.specLevel, "spec-anchored");
  assert.equal(rawPolicy.specLevel, "spec-anchored");
  assert.ok(policyMd.includes("`1.1.0`"));
  assert.ok(policyMd.includes("`spec-anchored`"));
  assert.ok(designMd.includes("`spec-anchored`"));

  for (const modelKey of Object.keys(policy.models)) {
    assert.ok(policyMd.includes(modelKey), `POLICY.md does not mention model ${modelKey}`);
    const model = policy.models[modelKey];
    assert.ok([1, 2, 3].includes(model.tier));
    assert.ok(model.allowedEfforts.length > 0);
    assert.ok(model.maxPrefixTokens > 0);
    assert.equal(typeof model.cache.minTokens, "number");
    assert.equal(typeof model.cache.ttlSec, "number");
    assert.equal(typeof model.cache.effortChangeResetsCache, "boolean");
  }

  // Routing defaults and the pinned platform are part of the JSON contract too.
  assert.ok(policyMd.includes(policy.pinnedPlatform.piPackage));
  assert.ok(policyMd.includes(policy.pinnedPlatform.piVersion));
  assert.ok(policyMd.includes(policy.pinnedPlatform.harborVersion));
  assert.ok(policyMd.includes("harbor.agents.installed.pi:Pi"));
  assert.ok(policy.routing.enabledByDefault === true);
  assert.ok(policyMd.includes(policy.routing.activeEngine));
  assert.ok(policyMd.includes(policy.routing.initialModel));
  assert.ok(policyMd.includes(policy.routing.defaultPinnedModel));
  assert.ok(policyMd.includes(policy.routing.subtaskDefaultModel));
  assert.ok(policyMd.toLowerCase().includes("enabled by default"));

  assert.equal(policy.budgets.softCeilingUsd, 0.5);
  assert.equal(policy.budgets.hardCeilingUsd, 1.5);
  assert.equal(policy.budgets.targetLatencyMs, 5000);
  assert.equal(policy.budgets.slowCallThresholdMs, 20000);
  assert.equal(policy.budgets.providerErrorFallbackThreshold, 2);
  assert.equal(policy.budgets.errorFallbackRespectsSensitiveFloor, true);
  assert.match(policyMd, /\$0\.50/);
  assert.match(policyMd, /\$1\.50/);
  assert.match(policyMd, /5,000 ms/);
  assert.match(policyMd, /20,000 ms/);

  assert.equal(policy.floors.sensitiveMinTier, 3);
  assert.equal(policy.floors.sensitiveMinEffort, "medium");
  assert.equal(policy.floors.stickySensitiveLock, true);
  for (const pattern of ["payments/", "auth/", "billing/", "crypto/", "security/", ".env", "migrations/"]) {
    assert.ok(policy.floors.sensitivePathPatterns.includes(pattern), `missing floor pattern ${pattern}`);
    assert.ok(policyMd.toLowerCase().includes(pattern.toLowerCase()), `POLICY.md does not explain ${pattern}`);
  }

  assert.equal(policy.hysteresis.stepUpOnFailure, true);
  assert.equal(policy.hysteresis.stepUpConsecutiveFailuresForFrontier, 2);
  assert.equal(policy.hysteresis.editThrashRepeatCount, 2);
  assert.equal(policy.hysteresis.editThrashLineWindow, 15);
  assert.equal(policy.hysteresis.stalledTurnsThreshold, 5);
  assert.equal(policy.hysteresis.cleanTurnsForStepDown, 3);
  assert.equal(policy.hysteresis.minTurnsBetweenSwitches, 2);
  assert.equal(policy.hysteresis.maxBreakEvenTurnsForWarmSwitch, 3);
  assert.equal(policy.hysteresis.assumedOutputTokensPerTurn, 350);
});

test("Model pool satisfies the source rule: >= 2 models, >= 2 providers, priciest >= 3x cheapest per token", () => {
  const models = Object.values(policy.models);
  assert.ok(models.length >= 2);
  assert.ok(new Set(models.map((m) => m.provider)).size >= 2);

  const paid = models.filter((m) => m.primaryPool);
  assert.ok(paid.length >= 2);
  assert.ok(new Set(paid.map((m) => m.provider)).size >= 2);

  const inputPrices = paid.map((m) => m.pricesPer1M.input);
  const outputPrices = paid.map((m) => m.pricesPer1M.output);
  const inputSpread = Math.max(...inputPrices) / Math.min(...inputPrices);
  const outputSpread = Math.max(...outputPrices) / Math.min(...outputPrices);
  assert.ok(inputSpread >= 3, `input spread is only ${inputSpread}`);
  assert.ok(outputSpread >= 3, `output spread is only ${outputSpread}`);

  // The documented spread is the one a reader sees in POLICY.md.
  assert.ok(policyMd.includes("8.82"));
  assert.ok(policyMd.includes("25.00"));
});

test("Rule precedence makes P0/P3/P5 floors non-bypassable by cost, provider, or no-switch rules", () => {
  assert.equal(policy.rulePrecedence[0], "P8_KILL_SWITCH");
  const index = (rule: string) => {
    const value = policy.rulePrecedence.indexOf(rule);
    assert.ok(value >= 0, `missing rule ${rule}`);
    return value;
  };

  const p0 = index("P0_NON_BYPASSABLE_FLOOR_INVARIANT");
  const p3 = index("P3_SENSITIVE_PATH_FLOOR");
  const p4 = index("P4_PREFIX_TPM_GUARDRAIL");
  const p4b = index("P4b_THOUGHT_SIGNATURE_COMPATIBILITY");
  const p5 = index("P5_STEP_UP_SIGNALS");
  const p1 = index("P1_HARD_COST_CEILING");
  const p2 = index("P2_PROVIDER_HEALTH_FALLBACK");
  const p7 = index("P7_NO_SWITCH_WARM_CACHE_AND_COOLDOWN");
  const p6 = index("P6_STEP_DOWN_HYSTERESIS");

  assert.ok(p0 < p4 && p0 < p4b && p0 < p5 && p0 < p1 && p0 < p2 && p0 < p7 && p0 < p6);
  assert.ok(p3 < p4 && p3 < p4b && p3 < p5 && p3 < p1 && p3 < p2 && p3 < p7 && p3 < p6);
  assert.ok(p5 < p1 && p5 < p2 && p5 < p7 && p5 < p6);
  assert.ok(p1 < p2 && p2 < p7 && p7 < p6);
});

test("Policy and design documents cover all Phase 1 required concepts", () => {
  const policyLower = policyMd.toLowerCase();
  for (const term of [
    "advice only",
    "step-up",
    "step-down",
    "no-switch",
    "latency",
    "cost ceiling",
    "sensitive path",
    "cache-write",
    "engine",
  ]) {
    assert.ok(policyLower.includes(term), `POLICY.md does not cover: ${term}`);
  }

  for (const term of [
    "DecisionEngine",
    "PolicyEngine",
    "SwitchCostModel",
    "ContextManager",
    "SignalTracker",
    "TraceLogger",
    "Level 1",
    "Level 2",
    "Compaction",
    "Phase 0",
  ]) {
    assert.ok(designMd.includes(term), `DESIGN.md does not cover: ${term}`);
  }

  // The source requires DESIGN.md to stay at or under two pages. 1,100 words is
  // a conservative proxy for two dense pages and fails loudly if it grows.
  const words = designMd.trim().split(/\s+/).length;
  assert.ok(words <= 1100, `DESIGN.md is ${words} words; keep it at or under two pages`);
});
