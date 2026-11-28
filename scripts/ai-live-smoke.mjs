/**
 * Opt-in live check: one real completion through the same transport the app uses.
 *
 * The packaged smoke suite proves the bridge, the key file and every screen
 * without spending anyone's credits. This script covers the other half — that a
 * real endpoint answers and that usage comes back — and is skipped by default.
 *
 *   WAYMARK_AI_LIVE=ollama                 bun run ai:live
 *   WAYMARK_AI_LIVE=openai WAYMARK_AI_KEY=sk-… bun run ai:live
 *   WAYMARK_AI_LIVE=lmstudio WAYMARK_AI_MODEL=qwen2.5 bun run ai:live
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ai = require("../electron/lib/ai.cjs");

const providerId = (process.env.WAYMARK_AI_LIVE || "").trim();
if (!providerId) {
  console.log("SKIP set WAYMARK_AI_LIVE to a provider id (for example ollama) to run the live check.");
  process.exit(0);
}

const provider = ai.PROVIDERS[providerId];
if (!provider) {
  console.error(`FAIL unknown provider "${providerId}". Try: ${Object.keys(ai.PROVIDERS).join(", ")}`);
  process.exit(1);
}

const localDefaults = { ollama: "llama3.2", lmstudio: "local-model", vllm: "local-model" };
const model = (process.env.WAYMARK_AI_MODEL || localDefaults[providerId] || "").trim();
if (!model) {
  console.error("FAIL set WAYMARK_AI_MODEL for this provider.");
  process.exit(1);
}

const started = Date.now();
try {
  const result = await ai.chat(
    {
      providerId,
      model,
      baseUrl: process.env.WAYMARK_AI_BASE_URL || "",
      temperature: 0,
      maxTokens: 64,
      messages: [{ role: "user", content: "Reply with the single word: ready" }],
    },
    process.env.WAYMARK_AI_KEY || "",
    { timeoutMs: 120000 },
  );
  const ms = Date.now() - started;
  console.log(`ok   ${provider.label} · ${model} answered in ${ms}ms`);
  console.log(`     text: ${result.text.slice(0, 120)}`);
  console.log(`     usage: ${result.usage ? JSON.stringify(result.usage) : "not reported"}`);
} catch (error) {
  console.error(`FAIL ${provider.label} · ${model}: ${error && error.message ? error.message : error}`);
  process.exit(1);
}
