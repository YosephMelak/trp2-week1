import { spawn } from "node:child_process";
import * as fs from "node:fs";
import type { PolicyConfig, SubtaskSpec, UsageSnapshot } from "./types.ts";
import { roundUsd, SwitchCostModel } from "./switch-cost.ts";

export interface SubtaskExecutionResult {
  status: "completed" | "failed" | "aborted";
  output: string;
  modelUsed: string;
  usage: UsageSnapshot;
  stderr: string;
}

/**
 * Formats a concise written spec for a fresh-context Level 2 sub-task.
 * Intentionally excludes full parent conversation history to keep prefix small and cold-cache cheap.
 */
export function buildSubtaskPrompt(spec: SubtaskSpec): string {
  const files = spec.relevantFiles.length > 0 ? spec.relevantFiles.map((f) => `- ${f}`).join("\n") : "- (discover as needed)";
  const constraints = spec.constraints.length > 0 ? spec.constraints.map((c) => `- ${c}`).join("\n") : "- Keep edits minimal and verified.";
  return [
    `# Sub-Task Spec`,
    `## Goal`,
    spec.goal,
    ``,
    `## Relevant Files`,
    files,
    ``,
    `## Constraints`,
    constraints,
    ``,
    `## Verification Command`,
    spec.verificationCommand || "(none provided)",
    ``,
    `## Expected Output`,
    spec.expectedOutput || "Concise summary of findings or changes made plus verification result.",
  ].join("\n");
}

/** Build the child `pi` argv. A policy extension is loaded so the child cannot bypass a floor. */
export function buildSubtaskPiArgs(params: {
  spec: SubtaskSpec;
  modelKey: string;
  effort: string;
  extensionEntry?: string;
}): string[] {
  const slashIdx = params.modelKey.indexOf("/");
  const provider = slashIdx > 0 ? params.modelKey.slice(0, slashIdx) : "";
  const modelId = slashIdx > 0 ? params.modelKey.slice(slashIdx + 1) : params.modelKey;
  return [
    "--mode",
    "json",
    "-p",
    "--no-session",
    ...(params.extensionEntry ? ["--extension", params.extensionEntry] : ["--no-extensions"]),
    ...(provider ? ["--provider", provider] : []),
    "--model",
    modelId,
    "--thinking",
    params.effort,
    buildSubtaskPrompt(params.spec),
  ];
}

function getPiBinaryInvocation(args: string[]): { command: string; args: string[] } {
  const currentScript = process.argv[1];
  const isBunVirtual =
    currentScript !== undefined &&
    (currentScript.startsWith("/$bunfs/root/") || /^[A-Za-z]:[\\/]~BUN[\\/]root[\\/]/.test(currentScript));
  if (currentScript && !isBunVirtual && fs.existsSync(currentScript)) {
    return { command: process.execPath, args: [currentScript, ...args] };
  }
  return { command: "pi", args };
}

/**
 * Spawns an isolated child `pi` subprocess (`--no-session --no-extensions`) for Level 2 sub-tasks.
 * Adapted from Pi's `examples/extensions/subagent/index.ts` (MIT).
 */
export async function runIsolatedSubtask(params: {
  spec: SubtaskSpec;
  modelKey: string;
  effort: string;
  cwd: string;
  policy: PolicyConfig;
  /** Entry module of the router extension; when set the child enforces floors itself. */
  extensionEntry?: string;
  /** Resolved policy JSON path handed to the child extension. */
  policyPath?: string;
  /** Matched sensitive paths inherited from parent session so child stays locked. */
  inheritedSensitivePaths?: string[];
  signal?: AbortSignal;
}): Promise<SubtaskExecutionResult> {
  const { spec, modelKey, effort, cwd, policy, extensionEntry, policyPath, inheritedSensitivePaths, signal } = params;
  const args = buildSubtaskPiArgs({ spec, modelKey, effort, extensionEntry });

  const start = Date.now();
  const inv = getPiBinaryInvocation(args);

  // The child inherits the provider keys but gets its own trace/receipt ids so
  // parent and child decision logs do not collide or overwrite parent receipt.json.
  const childEnv: NodeJS.ProcessEnv = { ...process.env, COPPERLINE_ROUTER_CHILD: "1" };
  delete childEnv.COPPERLINE_ROUTER_RECEIPT_PATH;
  if (policyPath) childEnv.COPPERLINE_POLICY_PATH = policyPath;
  if (inheritedSensitivePaths && inheritedSensitivePaths.length > 0) {
    childEnv.COPPERLINE_INHERITED_SENSITIVE_PATHS = inheritedSensitivePaths.join(",");
  }
  childEnv.COPPERLINE_TASK_ID = `${process.env.COPPERLINE_TASK_ID ?? "subtask"}__child`;
  childEnv.COPPERLINE_RUN_ID = `${process.env.COPPERLINE_RUN_ID ?? "subtask"}__child-${Date.now()}`;

  return await new Promise<SubtaskExecutionResult>((resolve) => {
    const proc = spawn(inv.command, inv.args, {
      cwd,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
      env: childEnv,
    });

    let buffer = "";
    let stderr = "";
    let finalText = "";
    let cachedInputTokens = 0;
    let uncachedInputTokens = 0;
    let cacheWriteTokens = 0;
    let outputTokens = 0;
    let actualCostUsd = 0;
    let stopReason = "stop";
    let aborted = false;

    const modelCfg = policy.models[modelKey];

    const processLine = (line: string) => {
      if (!line.trim()) return;
      try {
        const ev = JSON.parse(line) as any;
        if (ev.type === "message_end" && ev.message?.role === "assistant") {
          const msg = ev.message;
          stopReason = msg.stopReason ?? stopReason;
          for (const part of msg.content ?? []) {
            if (part.type === "text" && typeof part.text === "string") {
              finalText = part.text;
            }
          }
          const u = msg.usage;
          if (u) {
            const inp = Number(u.input ?? 0);
            const cr = Number(u.cacheRead ?? 0);
            const cw = Number(u.cacheWrite ?? 0);
            const out = Number(u.output ?? 0);
            uncachedInputTokens += inp;
            cachedInputTokens += cr;
            cacheWriteTokens += cw;
            outputTokens += out;
            if (modelCfg) {
              actualCostUsd += SwitchCostModel.computeUsd(modelCfg, inp, cr, cw, out);
            } else if (typeof u.cost?.total === "number") {
              actualCostUsd += u.cost.total;
            }
          }
        }
      } catch {
        // Ignore non-JSON diagnostic lines
      }
    };

    proc.stdout.on("data", (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) processLine(line);
    });

    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    const onAbort = () => {
      aborted = true;
      proc.kill("SIGTERM");
    };
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    }

    proc.on("close", (code) => {
      if (buffer.trim()) processLine(buffer);
      if (signal) signal.removeEventListener("abort", onAbort);
      const status: SubtaskExecutionResult["status"] = aborted
        ? "aborted"
        : code === 0 && stopReason !== "error"
        ? "completed"
        : "failed";

      resolve({
        status,
        output: finalText || stderr || "(no output)",
        modelUsed: modelKey,
        stderr,
        usage: {
          model: modelKey,
          effort: effort as UsageSnapshot["effort"],
          cachedInputTokens,
          uncachedInputTokens,
          cacheWriteTokens,
          outputTokens,
          actualCostUsd: roundUsd(actualCostUsd),
          latencyMs: Date.now() - start,
          stopReason,
        },
      });
    });

    proc.on("error", (err) => {
      resolve({
        status: "failed",
        output: `Failed to spawn sub-task pi process: ${err.message}`,
        modelUsed: modelKey,
        stderr: err.message,
        usage: {
          model: modelKey,
          effort: effort as UsageSnapshot["effort"],
          cachedInputTokens: 0,
          uncachedInputTokens: 0,
          cacheWriteTokens: 0,
          outputTokens: 0,
          actualCostUsd: 0,
          latencyMs: Date.now() - start,
          stopReason: "error",
        },
      });
    });
  });
}
