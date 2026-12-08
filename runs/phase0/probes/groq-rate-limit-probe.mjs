/**
 * Phase 0 probe: observe Groq free-tier tokens-per-minute behaviour.
 *
 * Runs in the pinned pi-sandbox image (Node 24, global fetch) with GROQ_API_KEY
 * supplied through --env-file. Sends large, short-output requests back-to-back and
 * records the HTTP status, x-ratelimit-* headers, and usage for every attempt.
 *
 * Usage inside the container:
 *   node /evidence/groq-rate-limit-probe.mjs
 */
import { readFileSync } from "node:fs";

const logPath = process.env.PHASE0_LOG || "/evidence/groq-rate-limit-probe.jsonl";
const padding = readFileSync(process.env.PADDING_FILE || "/evidence/cache-padding.txt", "utf8");
const key = process.env.GROQ_API_KEY;
const model = process.env.PROBE_GROQ_MODEL || "openai/gpt-oss-120b";
const attempts = Number.parseInt(process.env.PROBE_ATTEMPTS || "4", 10);

if (!key) {
  throw new Error("GROQ_API_KEY is not set");
}

const records = [];
function record(entry) {
  const line = JSON.stringify({ ts: new Date().toISOString(), ...entry });
  records.push(line);
  console.log(line);
}

for (let attempt = 1; attempt <= attempts; attempt += 1) {
  const started = Date.now();
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: padding },
        { role: "user", content: `Rate-limit probe attempt ${attempt}. Reply with the single word OK.` },
      ],
      max_tokens: 8,
      temperature: 0,
    }),
  });

  const text = await response.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Provider error bodies are sometimes plain text.
  }

  const headers = {};
  for (const name of [
    "x-ratelimit-limit-requests",
    "x-ratelimit-remaining-requests",
    "x-ratelimit-reset-requests",
    "x-ratelimit-limit-tokens",
    "x-ratelimit-remaining-tokens",
    "x-ratelimit-reset-tokens",
    "retry-after",
  ]) {
    const value = response.headers.get(name);
    if (value !== null) headers[name] = value;
  }

  record({
    event: "groq_request",
    attempt,
    model,
    status: response.status,
    durationMs: Date.now() - started,
    headers,
    usage: parsed?.usage ?? null,
    error: response.ok ? null : parsed?.error ?? text.slice(0, 600),
  });

  if (response.status === 429) break;
}

// Persist the same JSONL outside stdout so the evidence survives a truncated console.
const { appendFileSync } = await import("node:fs");
appendFileSync(logPath, `${records.join("\n")}\n`, "utf8");
