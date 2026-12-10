import type { DecisionEngine, EffortLevel, EngineAdvice, PolicyConfig, SessionFeatures } from "../types.ts";

interface ClassifierResponse {
  tier?: "cheap" | "standard" | "frontier";
  effort?: EffortLevel;
  confidence?: number;
  reason?: string;
}

/**
 * Engine 2 (Hosted Decision Engine): Calls a fast hosted classifier model (Groq, else Gemini; not Jev)
 * with a concise session feature summary and returns raw model/effort advice.
 * Completely unaware of policy floors or cache economics; falls back safely on network timeout.
 */
export class LlmClassifierEngine implements DecisionEngine {
  readonly name = "llm-classifier";
  private readonly policy: PolicyConfig;
  private readonly timeoutMs: number;
  private readonly cache = new Map<string, EngineAdvice>();

  constructor(policy: PolicyConfig, timeoutMs = 3500) {
    this.policy = policy;
    this.timeoutMs = timeoutMs;
  }

  private featureSignature(f: SessionFeatures): string {
    return JSON.stringify({
      t: f.turnIndex === 0 ? 0 : Math.floor(f.turnIndex / 2),
      fail: f.consecutiveFailures,
      testFail: f.testFailureDetected,
      thrash: f.editThrashCount,
      stall: f.stalledTurns,
      clean: f.cleanTurnsStreak >= 3,
      pBucket: Math.floor(f.prefixTokens / 4000),
      promptHead: f.promptPreview.slice(0, 120),
    });
  }

  async suggest(features: SessionFeatures, signal?: AbortSignal): Promise<EngineAdvice> {
    const sig = this.featureSignature(features);
    const cached = this.cache.get(sig);
    if (cached) return cached;

    const groqKey = process.env.GROQ_API_KEY?.trim();
    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    const start = Date.now();

    try {
      let rawText = "";
      let inputTok = 0;
      let outputTok = 0;

      const systemPrompt =
        'You are a coding-task difficulty classifier. Reply ONLY with compact JSON: {"tier":"cheap"|"standard"|"frontier","effort":"low"|"medium"|"high","confidence":0.0-1.0,"reason":"short phrase"}.';
      const userPrompt = JSON.stringify({
        turnIndex: features.turnIndex,
        prefixTokens: features.prefixTokens,
        consecutiveFailures: features.consecutiveFailures,
        testFailureDetected: features.testFailureDetected,
        editThrashCount: features.editThrashCount,
        stalledTurns: features.stalledTurns,
        cleanTurnsStreak: features.cleanTurnsStreak,
        recentFiles: features.recentFiles.slice(-5),
        taskSnippet: features.promptPreview.slice(0, 600),
      });

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      if (signal) {
        signal.addEventListener("abort", () => controller.abort(), { once: true });
      }

      try {
        if (groqKey) {
          const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${groqKey}`,
            },
            body: JSON.stringify({
              model: "openai/gpt-oss-20b",
              temperature: 0,
              max_tokens: 140,
              messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt },
              ],
            }),
            signal: controller.signal,
          });
          if (!resp.ok) throw new Error(`Groq classifier HTTP ${resp.status}`);
          const json = (await resp.json()) as any;
          rawText = json?.choices?.[0]?.message?.content ?? "";
          inputTok = json?.usage?.prompt_tokens ?? 0;
          outputTok = json?.usage?.completion_tokens ?? 0;
        } else if (geminiKey) {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(geminiKey)}`;
          const resp = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: `${systemPrompt}\n\nInput:\n${userPrompt}` }] }],
              generationConfig: { temperature: 0, maxOutputTokens: 160 },
            }),
            signal: controller.signal,
          });
          if (!resp.ok) throw new Error(`Gemini classifier HTTP ${resp.status}`);
          const json = (await resp.json()) as any;
          rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
          inputTok = json?.usageMetadata?.promptTokenCount ?? 0;
          outputTok = json?.usageMetadata?.candidatesTokenCount ?? 0;
        } else {
          throw new Error("No classifier API key available");
        }
      } finally {
        clearTimeout(timer);
      }

      const parsed = extractJson(rawText);
      const tier = parsed.tier ?? "standard";
      const suggestedModel =
        tier === "frontier"
          ? this.policy.routing.defaultPinnedModel
          : tier === "cheap"
          ? this.policy.routing.subtaskDefaultModel
          : this.policy.routing.initialModel;
      const suggestedEffort: EffortLevel =
        parsed.effort && ["low", "medium", "high"].includes(parsed.effort) ? parsed.effort : "medium";
      const advice: EngineAdvice = {
        engineName: this.name,
        suggestedModel,
        suggestedEffort,
        confidence: typeof parsed.confidence === "number" ? Math.max(0, Math.min(1, parsed.confidence)) : 0.7,
        rationale: parsed.reason || `Hosted classifier chose ${tier}`,
        classifierTokens: { input: inputTok, output: outputTok },
        latencyMs: Date.now() - start,
      };
      this.cache.set(sig, advice);
      return advice;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        engineName: this.name,
        suggestedModel: this.policy.routing.initialModel,
        suggestedEffort: this.policy.routing.initialEffort,
        confidence: 0.4,
        rationale: `Classifier fallback (${msg})`,
        latencyMs: Date.now() - start,
      };
    }
  }
}

function extractJson(text: string): ClassifierResponse {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return {};
  try {
    return JSON.parse(match[0]) as ClassifierResponse;
  } catch {
    return {};
  }
}
