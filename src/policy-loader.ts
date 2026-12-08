import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { PolicyConfig } from "./types.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Resolve the policy JSON file from env override, extension dir, or repo root. */
export function resolvePolicyPath(customPath?: string): string {
  const candidates = [
    customPath,
    process.env.COPPERLINE_POLICY_PATH,
    join(__dirname, "copperline-policy.json"),
    join(__dirname, "..", "policy", "copperline-policy.json"),
    resolve(process.cwd(), "policy", "copperline-policy.json"),
  ].filter((p): p is string => Boolean(p && p.trim()));

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(`Copperline policy file not found. Checked: ${candidates.join(", ")}`);
}

/** Load and structurally validate the versioned Copperline routing policy. */
export function loadPolicyConfig(customPath?: string): PolicyConfig {
  const path = resolvePolicyPath(customPath);
  const raw = readFileSync(path, "utf8");
  const parsed = JSON.parse(raw) as PolicyConfig;

  if (!parsed.version || !parsed.models || !parsed.routing || !parsed.floors || !parsed.hysteresis) {
    throw new Error(`Invalid Copperline policy schema at ${path}`);
  }
  if (!parsed.models[parsed.routing.defaultPinnedModel]) {
    throw new Error(`defaultPinnedModel '${parsed.routing.defaultPinnedModel}' is missing from models allowlist`);
  }
  if (!parsed.models[parsed.routing.initialModel]) {
    throw new Error(`initialModel '${parsed.routing.initialModel}' is missing from models allowlist`);
  }
  if (!parsed.models[parsed.routing.subtaskDefaultModel]) {
    throw new Error(`subtaskDefaultModel '${parsed.routing.subtaskDefaultModel}' is missing from models allowlist`);
  }
  return parsed;
}
