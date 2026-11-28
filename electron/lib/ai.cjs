"use strict";

/**
 * Bring-your-own-key AI transport for the main process.
 *
 * Why here and not in the renderer:
 *  - the API key never enters page JavaScript (a renderer XSS cannot read it);
 *  - no CORS preflight, which most provider APIs would reject from a file:// page;
 *  - one place that knows each provider's wire format.
 *
 * Keys are stored in `ai-keys.json` next to the workspace, encrypted with the
 * OS keychain through Electron's safeStorage when it is available. Workspace
 * backups therefore never contain credentials.
 */

const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_TIMEOUT_MS = 90000;
const MAX_MESSAGE_CHARS = 120000;
const AZURE_API_VERSION = "2024-10-21";
/** Modern models accept far more output than the old 8k cap; keep it bounded. */
const MAX_TOKENS_CAP = 32768;
const RETRY_DELAYS_MS = [500, 1500];
const RETRY_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

/** In-flight requests by id, so the renderer can cancel a stream. */
const activeRequests = new Map();

function cancel(requestId) {
  const controller = activeRequests.get(requestId);
  if (!controller) return false;
  controller.waymarkCancelled = true;
  controller.abort();
  // Hosts whose fetch rejects foreign AbortSignals cannot abort through the
  // signal; cancelling the response body is the portable equivalent.
  if (typeof controller.waymarkBodyAbort === "function") {
    try {
      controller.waymarkBodyAbort();
    } catch {}
  }
  activeRequests.delete(requestId);
  return true;
}

/**
 * undici validates `signal` by realm. When fetch and AbortController come from
 * different realms — jsdom-based tests, some embedded runtimes — it throws this
 * TypeError instead of fetching. The request itself can still run, so we retry
 * once without a signal and cancel cooperatively from then on.
 */
function isForeignSignalError(error) {
  return (
    error instanceof TypeError &&
    /AbortSignal/i.test(String(error.message || "")) &&
    /instance|signal/i.test(String(error.message || ""))
  );
}

class AIError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "AIError";
    this.status = typeof status === "number" ? status : 0;
  }
}

/* ---------- Provider table ---------- */

/**
 * kind decides the wire format:
 *   openai | anthropic | google | azure | cohere
 * Keep ids in sync with src/lib/ai/providers.ts.
 */
const PROVIDERS = {
  openai: { kind: "openai", baseUrl: "https://api.openai.com/v1", requiresKey: true, label: "OpenAI" },
  anthropic: { kind: "anthropic", baseUrl: "https://api.anthropic.com", requiresKey: true, label: "Anthropic (Claude)" },
  google: {
    kind: "google",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    requiresKey: true,
    label: "Google Gemini",
  },
  "azure-openai": { kind: "azure", baseUrl: "", requiresKey: true, label: "Azure OpenAI" },
  openrouter: { kind: "openai", baseUrl: "https://openrouter.ai/api/v1", requiresKey: true, label: "OpenRouter", openrouter: true },
  groq: { kind: "openai", baseUrl: "https://api.groq.com/openai/v1", requiresKey: true, label: "Groq" },
  mistral: { kind: "openai", baseUrl: "https://api.mistral.ai/v1", requiresKey: true, label: "Mistral AI" },
  cohere: { kind: "cohere", baseUrl: "https://api.cohere.com", requiresKey: true, label: "Cohere" },
  deepseek: { kind: "openai", baseUrl: "https://api.deepseek.com/v1", requiresKey: true, label: "DeepSeek" },
  xai: { kind: "openai", baseUrl: "https://api.x.ai/v1", requiresKey: true, label: "xAI (Grok)" },
  together: { kind: "openai", baseUrl: "https://api.together.xyz/v1", requiresKey: true, label: "Together AI" },
  fireworks: {
    kind: "openai",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    requiresKey: true,
    label: "Fireworks AI",
  },
  perplexity: { kind: "openai", baseUrl: "https://api.perplexity.ai", requiresKey: true, label: "Perplexity" },
  cerebras: { kind: "openai", baseUrl: "https://api.cerebras.ai/v1", requiresKey: true, label: "Cerebras" },
  deepinfra: {
    kind: "openai",
    baseUrl: "https://api.deepinfra.com/v1/openai",
    requiresKey: true,
    label: "DeepInfra",
  },
  hyperbolic: { kind: "openai", baseUrl: "https://api.hyperbolic.xyz/v1", requiresKey: true, label: "Hyperbolic" },
  nebius: { kind: "openai", baseUrl: "https://api.studio.nebius.ai/v1", requiresKey: true, label: "Nebius AI Studio" },
  ollama: { kind: "openai", baseUrl: "http://127.0.0.1:11434/v1", requiresKey: false, label: "Ollama" },
  lmstudio: { kind: "openai", baseUrl: "http://127.0.0.1:1234/v1", requiresKey: false, label: "LM Studio" },
  vllm: { kind: "openai", baseUrl: "http://127.0.0.1:8000/v1", requiresKey: false, label: "vLLM" },
  "openai-compatible": { kind: "openai", baseUrl: "", requiresKey: false, label: "OpenAI-compatible gateway" },
  custom: { kind: "openai", baseUrl: "", requiresKey: false, label: "Custom provider" },
};

/* ---------- Request validation ---------- */

const ROLES = new Set(["system", "user", "assistant"]);

function normalizeRequest(payload) {
  if (!payload || typeof payload !== "object") throw new AIError("Malformed AI request.");
  const providerId = typeof payload.providerId === "string" ? payload.providerId : "";
  const provider = PROVIDERS[providerId];
  if (!provider) throw new AIError("Unknown AI provider. Pick one in Settings → AI.");

  const model = typeof payload.model === "string" ? payload.model.trim() : "";
  if (!model || model.length > 200) throw new AIError("Enter a model name in Settings → AI.");

  const baseUrl = normalizeBaseUrl(
    (typeof payload.baseUrl === "string" && payload.baseUrl.trim()) || provider.baseUrl,
    provider,
  );

  const temperature = clamp(Number(payload.temperature), 0, 2, 0.4);
  const maxTokens = Math.round(clamp(Number(payload.maxTokens), 64, MAX_TOKENS_CAP, 1200));

  if (!Array.isArray(payload.messages) || payload.messages.length === 0) {
    throw new AIError("Nothing to send.");
  }
  if (payload.messages.length > 60) throw new AIError("That conversation is too long. Start a new one.");

  let total = 0;
  const messages = payload.messages.map((m) => {
    if (!m || typeof m !== "object" || !ROLES.has(m.role) || typeof m.content !== "string") {
      throw new AIError("Malformed AI message.");
    }
    const content = m.content;
    total += content.length;
    return { role: m.role, content };
  });
  if (total > MAX_MESSAGE_CHARS) throw new AIError("That request is too large. Shorten the input and try again.");
  if (!messages.some((m) => m.role === "user")) throw new AIError("Nothing to send.");

  return { providerId, provider, model, baseUrl, temperature, maxTokens, messages };
}

function clamp(n, min, max, fallback) {
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function isPrivateHost(hostname) {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]") return true;
  if (host.endsWith(".local") || host.endsWith(".localhost")) return true;
  if (/^10\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;
  return false;
}

function normalizeBaseUrl(raw, provider) {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) {
    throw new AIError(
      `${provider.label} needs a base URL, for example https://your-host/v1. Set it in Settings → AI.`,
    );
  }
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    throw new AIError("That base URL is not a valid URL.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new AIError("The base URL must start with https:// (or http:// for a local server).");
  }
  if (url.protocol === "http:" && !isPrivateHost(url.hostname)) {
    throw new AIError("Use https:// for a public endpoint. Plain http is allowed only for local or private addresses.");
  }
  return trimmed.replace(/\/+$/, "");
}

/* ---------- Wire formats ---------- */

function appendPath(base, suffix) {
  if (base.endsWith(suffix)) return base;
  return `${base}${suffix}`;
}

function openAIEndpoint(base) {
  if (base.endsWith("/chat/completions")) return base;
  let root = base;
  try {
    const url = new URL(base);
    if (url.pathname === "" || url.pathname === "/") root = `${base}/v1`;
  } catch {}
  return `${root}/chat/completions`;
}

function needsMaxCompletionTokens(model) {
  return /^(o1|o3|o4|gpt-5)/i.test(model);
}

/**
 * Reasoning models fix temperature server-side: sending anything but the
 * default returns a 400. Omitting the field is accepted everywhere, so that is
 * what we do instead of guessing the vendor's allowed value.
 */
function fixedTemperature(model) {
  return /^(o1|o3|o4|gpt-5)/i.test(model);
}

function buildRequest(request, apiKey, stream = false) {
  const { provider, model, baseUrl, temperature, maxTokens, messages } = request;

  if (provider.kind === "openai") {
    const headers = { "content-type": "application/json" };
    if (apiKey) headers.authorization = `Bearer ${apiKey}`;
    if (provider.openrouter) {
      headers["http-referer"] = "https://waymark.local";
      headers["x-title"] = "Waymark";
    }
    const body = { model, messages, stream };
    if (!fixedTemperature(model)) body.temperature = temperature;
    if (needsMaxCompletionTokens(model)) body.max_completion_tokens = maxTokens;
    else body.max_tokens = maxTokens;
    // Without this, OpenAI streams omit token counts and the spend ledger is blind.
    if (stream) body.stream_options = { include_usage: true };
    return { url: openAIEndpoint(baseUrl), headers, body };
  }

  if (provider.kind === "anthropic") {
    const system = messages
      .filter((m) => m.role === "system")
      .map((m) => m.content)
      .join("\n\n");
    const chat = messages
      .filter((m) => m.role !== "system")
      .map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content }));
    if (!chat.length) throw new AIError("Nothing to send.");
    const body = { model, max_tokens: maxTokens, temperature, messages: chat, stream };
    if (system) body.system = system;
    return {
      url: appendPath(baseUrl, baseUrl.endsWith("/v1") ? "/messages" : "/v1/messages"),
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey || "",
        "anthropic-version": "2023-06-01",
      },
      body,
    };
  }

  if (provider.kind === "google") {
    const system = messages
      .filter((m) => m.role === "system")
      .map((m) => m.content)
      .join("\n\n");
    const contents = messages
      .filter((m) => m.role !== "system")
      .map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
    const body = {
      contents,
      generationConfig: {
        maxOutputTokens: maxTokens,
        ...(fixedTemperature(model) ? {} : { temperature }),
      },
    };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    const suffix = stream ? "streamGenerateContent?alt=sse" : "generateContent";
    const url = `${appendPath(baseUrl, `/models/${encodeURIComponent(model)}`)}:${suffix}${stream ? "&" : "?"}key=${encodeURIComponent(apiKey || "")}`;
    return { url, headers: { "content-type": "application/json" }, body };
  }

  if (provider.kind === "azure") {
    const version = AZURE_API_VERSION;
    const url = `${baseUrl}/openai/deployments/${encodeURIComponent(model)}/chat/completions?api-version=${version}`;
    return {
      url,
      headers: { "content-type": "application/json", "api-key": apiKey || "" },
      body: {
        messages,
        max_tokens: maxTokens,
        stream,
        ...(fixedTemperature(model) ? {} : { temperature }),
      },
    };
  }

  if (provider.kind === "cohere") {
    return {
      url: appendPath(baseUrl, baseUrl.endsWith("/v2") ? "/chat" : "/v2/chat"),
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey || ""}` },
      body: { model, messages, temperature, max_tokens: maxTokens, stream },
    };
  }

  throw new AIError("Unsupported provider type.");
}

/* ---------- Response parsing ---------- */

function readOpenAIText(json) {
  const choice = json && Array.isArray(json.choices) ? json.choices[0] : null;
  const message = choice && choice.message ? choice.message : null;
  if (message) {
    if (typeof message.content === "string") return message.content;
    // Some gateways return content parts.
    if (Array.isArray(message.content)) {
      return message.content
        .map((part) => (typeof part === "string" ? part : part && typeof part.text === "string" ? part.text : ""))
        .join("");
    }
    // Reasoning models can put the answer in refusal/annotations only.
  }
  if (choice && typeof choice.text === "string") return choice.text;
  return "";
}

function parseResponse(kind, json) {
  if (kind === "openai" || kind === "azure") {
    const text = readOpenAIText(json);
    const usage = json && json.usage ? json.usage : null;
    return {
      text,
      usage: usage
        ? { inputTokens: usage.prompt_tokens || usage.input_tokens || 0, outputTokens: usage.completion_tokens || usage.output_tokens || 0 }
        : null,
    };
  }
  if (kind === "anthropic") {
    const parts = json && Array.isArray(json.content) ? json.content : [];
    const text = parts
      .filter((p) => p && (p.type === "text" || typeof p.text === "string"))
      .map((p) => (typeof p.text === "string" ? p.text : ""))
      .join("");
    const usage = json && json.usage;
    return {
      text,
      usage: usage ? { inputTokens: usage.input_tokens || 0, outputTokens: usage.output_tokens || 0 } : null,
    };
  }
  if (kind === "google") {
    const candidate = json && Array.isArray(json.candidates) ? json.candidates[0] : null;
    const parts = candidate && candidate.content && Array.isArray(candidate.content.parts) ? candidate.content.parts : [];
    const text = parts.map((p) => (p && typeof p.text === "string" ? p.text : "")).join("");
    const usage = json && json.usageMetadata;
    return {
      text,
      usage: usage
        ? { inputTokens: usage.promptTokenCount || 0, outputTokens: usage.candidatesTokenCount || 0 }
        : null,
    };
  }
  if (kind === "cohere") {
    const text =
      json && json.message && Array.isArray(json.message.content)
        ? json.message.content.map((c) => (c && typeof c.text === "string" ? c.text : "")).join("")
        : json && typeof json.text === "string"
          ? json.text
          : "";
    const usage = json && json.usage && json.usage.tokens;
    return {
      text,
      usage: usage ? { inputTokens: usage.input_tokens || 0, outputTokens: usage.output_tokens || 0 } : null,
    };
  }
  return { text: "", usage: null };
}

function describeHttpError(status, bodyText, provider) {
  let detail = "";
  try {
    const json = JSON.parse(bodyText);
    const err = json && json.error;
    if (typeof err === "string") detail = err;
    else if (err && typeof err.message === "string") detail = err.message;
    else if (typeof json.message === "string") detail = json.message;
    else if (Array.isArray(json.errors) && json.errors[0] && typeof json.errors[0].message === "string") {
      detail = json.errors[0].message;
    }
  } catch {}
  if (!detail) detail = (bodyText || "").replace(/\s+/g, " ").slice(0, 300);

  if (status === 401 || status === 403) {
    return `${provider.label} rejected the API key (${status}). Check the key in Settings → AI.${detail ? ` ${detail}` : ""}`;
  }
  if (status === 404) {
    return `The model or endpoint was not found (404). Check the model name and base URL.${detail ? ` ${detail}` : ""}`;
  }
  if (status === 429) {
    return `${provider.label} is rate-limiting or out of credit (429). Try again shortly or switch models.${detail ? ` ${detail}` : ""}`;
  }
  return `${provider.label} returned ${status}.${detail ? ` ${detail}` : ""}`;
}

/* ---------- Transport ---------- */

async function chat(payload, apiKey, options) {
  const request = normalizeRequest(payload);
  const { provider } = request;
  const key = typeof apiKey === "string" ? apiKey.trim() : "";

  if (provider.requiresKey && !key) {
    throw new AIError(`${provider.label} needs an API key. Add one in Settings → AI.`);
  }

  const wantsStream =
    Boolean(options && typeof options.onDelta === "function") && provider.kind !== "cohere";
  const built = buildRequest(request, key, wantsStream);
  const timeoutMs =
    options && Number.isFinite(options.timeoutMs) ? Math.max(1000, Math.min(300000, options.timeoutMs)) : DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const requestId = options && typeof options.requestId === "string" ? options.requestId : "";
  if (requestId) activeRequests.set(requestId, controller);
  const timer = setTimeout(() => {
    controller.waymarkTimedOut = true;
    controller.abort();
    if (typeof controller.waymarkBodyAbort === "function") {
      try {
        controller.waymarkBodyAbort();
      } catch {}
    }
  }, timeoutMs);
  const fetchImpl = (options && options.fetchImpl) || fetch;
  const sleep = (options && options.sleepImpl) || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const requestInit = (signal) => ({
    method: "POST",
    headers: built.headers,
    body: JSON.stringify(built.body),
    ...(signal ? { signal } : {}),
  });

  let response;
  let usedForeignSignalFallback = false;
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        response = await fetchImpl(built.url, requestInit(controller.signal));
      } catch (error) {
        if (error && error.name === "AbortError") throw error;
        if (!usedForeignSignalFallback && isForeignSignalError(error)) {
          usedForeignSignalFallback = true;
          response = await fetchImpl(built.url, requestInit(undefined));
        } else if (attempt < RETRY_DELAYS_MS.length) {
          await sleep(RETRY_DELAYS_MS[attempt]);
          continue;
        } else {
          throw error;
        }
      }
      if (response.ok || !RETRY_STATUSES.has(response.status) || attempt >= RETRY_DELAYS_MS.length) break;
      // Rate limits and transient server errors are worth one more try, and
      // Retry-After is honoured instead of hammering the provider.
      let retryAfter = 0;
      try {
        retryAfter = Number(response.headers.get("retry-after"));
      } catch {}
      try {
        await response.text();
      } catch {}
      const wait =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter * 1000, 8000)
          : RETRY_DELAYS_MS[attempt];
      await sleep(wait);
    }
  } catch (error) {
    if (error && error.name === "AbortError") {
      throw new AIError(
        controller.waymarkCancelled
          ? "The request was cancelled."
          : `The request timed out after ${Math.round(timeoutMs / 1000)} s.`,
      );
    }
    const local = /^http:\/\//.test(request.baseUrl);
    const message = error && error.message ? error.message : String(error);
    throw new AIError(
      local
        ? `Could not reach ${provider.label} at ${request.baseUrl}. Is the local server running? (${message})`
        : `Could not reach ${provider.label}. Check your connection and base URL. (${message})`,
    );
  }

  if (wantsStream) {
    try {
      const streamed = await readSSE(response, provider.kind, options.onDelta, controller);
      if (controller.waymarkCancelled) throw new AIError("The request was cancelled.");
      if (controller.waymarkTimedOut) {
        throw new AIError(`The request timed out after ${Math.round(timeoutMs / 1000)} s.`);
      }
      const streamedText = (streamed.text || "").trim();
      if (!streamedText) {
        throw new AIError("The model returned an empty response.");
      }
      return {
        ok: true,
        text: streamedText,
        usage: streamed.usage,
        providerId: request.providerId,
        model: request.model,
        streamed: true,
      };
    } catch (error) {
      if (error && error.name === "AbortError") {
        throw new AIError(
          controller.waymarkCancelled
            ? "The request was cancelled."
            : `The request timed out after ${Math.round(timeoutMs / 1000)} s.`,
        );
      }
      throw error;
    } finally {
      clearTimeout(timer);
      if (requestId) activeRequests.delete(requestId);
    }
  }

  const text = await response.text();
  clearTimeout(timer);
  if (requestId) activeRequests.delete(requestId);
  if (!response.ok) throw new AIError(describeHttpError(response.status, text, provider), response.status);

  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new AIError(`${provider.label} returned a response that was not JSON.`);
  }

  const parsed = parseResponse(provider.kind, json);
  if (!parsed.text || !parsed.text.trim()) {
    // Surface refusals/blocked completions instead of an empty bubble.
    const blocked =
      (json && json.promptFeedback && json.promptFeedback.blockReason) ||
      (json && json.candidates && json.candidates[0] && json.candidates[0].finishReason) ||
      (json && json.choices && json.choices[0] && json.choices[0].finish_reason) ||
      (json && json.stop_reason);
    throw new AIError(
      blocked
        ? `The model stopped without an answer (${blocked}). Try rephrasing or another model.`
        : "The model returned an empty response.",
    );
  }

  return {
    ok: true,
    text: parsed.text.trim(),
    usage: parsed.usage,
    providerId: request.providerId,
    model: request.model,
  };
}

/* ---------- Streaming ---------- */

/** Text carried by one server-sent event, per wire format. */
function streamDelta(kind, json) {
  if (!json || typeof json !== "object") return "";
  if (kind === "openai" || kind === "azure") {
    const choice = Array.isArray(json.choices) ? json.choices[0] : null;
    const delta = choice && choice.delta ? choice.delta : null;
    if (delta && typeof delta.content === "string") return delta.content;
    if (delta && Array.isArray(delta.content)) {
      return delta.content.map((part) => (part && typeof part.text === "string" ? part.text : "")).join("");
    }
    return "";
  }
  if (kind === "anthropic") {
    if (json.type === "content_block_delta" && json.delta && typeof json.delta.text === "string") {
      return json.delta.text;
    }
    return "";
  }
  if (kind === "google") {
    const candidate = Array.isArray(json.candidates) ? json.candidates[0] : null;
    const parts = candidate && candidate.content && Array.isArray(candidate.content.parts) ? candidate.content.parts : [];
    return parts.map((part) => (part && typeof part.text === "string" ? part.text : "")).join("");
  }
  return "";
}

/** Token counts arrive in a different event per provider. */
function streamUsage(kind, json) {
  if (!json || typeof json !== "object") return null;
  if ((kind === "openai" || kind === "azure") && json.usage) {
    return {
      inputTokens: json.usage.prompt_tokens || json.usage.input_tokens || 0,
      outputTokens: json.usage.completion_tokens || json.usage.output_tokens || 0,
    };
  }
  if (kind === "anthropic" && json.type === "message_delta" && json.usage) {
    return { inputTokens: json.usage.input_tokens || 0, outputTokens: json.usage.output_tokens || 0 };
  }
  if (kind === "google" && json.usageMetadata) {
    return {
      inputTokens: json.usageMetadata.promptTokenCount || 0,
      outputTokens: json.usageMetadata.candidatesTokenCount || 0,
    };
  }
  return null;
}

/**
 * Read an SSE body, emitting text as it arrives. Exported for tests: the parser
 * is the part that differs between providers, and it is where a silent empty
 * stream would otherwise hide.
 */
async function readSSE(response, kind, onDelta, controller) {
  if (!response.body || typeof response.body.getReader !== "function") {
    // No streaming body available (a proxy buffered it): read it whole.
    const raw = await response.text();
    const text = parseBufferedStream(kind, raw);
    if (text) onDelta(text);
    return { text, usage: null };
  }
  const reader = response.body.getReader();
  if (controller) {
    // Lets cancel() stop a body whose signal could not be used by fetch.
    controller.waymarkBodyAbort = () => {
      try {
        reader.cancel();
      } catch {}
    };
  }
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let usage = null;
  for (;;) {
    if (controller && (controller.waymarkCancelled || controller.waymarkTimedOut)) break;
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let split = buffer.indexOf("\n\n");
    while (split !== -1) {
      const event = buffer.slice(0, split);
      buffer = buffer.slice(split + 2);
      for (const line of event.split("\n")) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        let json;
        try {
          json = JSON.parse(data);
        } catch {
          continue;
        }
        const piece = streamDelta(kind, json);
        if (piece) {
          text += piece;
          onDelta(piece);
        }
        const counts = streamUsage(kind, json);
        if (counts) usage = counts;
      }
      split = buffer.indexOf("\n\n");
    }
  }
  return { text, usage };
}

/** Some gateways ignore stream=true and send one normal JSON body. */
function parseBufferedStream(kind, raw) {
  try {
    const json = JSON.parse(raw);
    const parsed = parseResponse(kind, json);
    return parsed.text || "";
  } catch {
    return "";
  }
}

/* ---------- Model discovery ---------- */

function normalizeModelList(kind, json) {
  const names = [];
  const push = (value) => {
    if (typeof value === "string" && value && !names.includes(value)) names.push(value);
  };
  if (!json || typeof json !== "object") return names;
  const rows = Array.isArray(json.data) ? json.data : Array.isArray(json.models) ? json.models : [];
  for (const row of rows) {
    if (typeof row === "string") push(row);
    else if (row && typeof row === "object") {
      const name = typeof row.id === "string" ? row.id : typeof row.name === "string" ? row.name : "";
      push(kind === "google" ? name.replace(/^models\//, "") : name);
    }
  }
  return names.sort((a, b) => a.localeCompare(b));
}

/**
 * GET the provider's model catalogue. Used by the Settings picker so custom
 * gateways do not require typing an exact model id from memory.
 */
async function listModels(payload, apiKey, options) {
  const providerId = payload && typeof payload.providerId === "string" ? payload.providerId : "";
  const provider = PROVIDERS[providerId];
  if (!provider) throw new AIError("Unknown AI provider. Pick one in Settings → AI.");
  const baseUrl = normalizeBaseUrl((payload && payload.baseUrl) || provider.baseUrl, provider);
  const key = typeof apiKey === "string" ? apiKey.trim() : "";
  const headers = { accept: "application/json" };
  let url;
  if (provider.kind === "anthropic") {
    url = appendPath(baseUrl, baseUrl.endsWith("/v1") ? "/models" : "/v1/models");
    headers["x-api-key"] = key;
    headers["anthropic-version"] = "2023-06-01";
  } else if (provider.kind === "google") {
    url = `${appendPath(baseUrl, "/models")}?key=${encodeURIComponent(key)}`;
  } else if (provider.kind === "azure") {
    url = `${baseUrl}/openai/models?api-version=${AZURE_API_VERSION}`;
    headers["api-key"] = key;
  } else {
    url = `${openAIEndpoint(baseUrl).replace(/\/chat\/completions$/, "")}/models`;
    if (key) headers.authorization = `Bearer ${key}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  const fetchImpl = (options && options.fetchImpl) || fetch;
  const unreachable = () =>
    new AIError(`Could not reach ${provider.label} to list models. Check the base URL and connection.`);
  let response;
  try {
    try {
      response = await fetchImpl(url, { method: "GET", headers, signal: controller.signal });
    } catch (error) {
      if (error && error.name === "AbortError") throw error;
      if (!isForeignSignalError(error)) throw error;
      // Same cross-realm signal limitation as chat(): retry without it.
      response = await fetchImpl(url, { method: "GET", headers });
    }
  } catch (error) {
    if (error && error.name === "AbortError") throw new AIError("Listing models timed out.");
    throw unreachable();
  } finally {
    clearTimeout(timer);
  }
  const body = await response.text();
  if (!response.ok) throw new AIError(describeHttpError(response.status, body, provider), response.status);
  let json;
  try {
    json = JSON.parse(body);
  } catch {
    throw new AIError(`${provider.label} did not return a JSON model list.`);
  }
  const models = normalizeModelList(provider.kind, json);
  if (!models.length) throw new AIError("The provider returned no models. Type a model id instead.");
  return { ok: true, models };
}

/* ---------- Key store ---------- */

function keysPath(userDataDir) {
  return path.join(userDataDir, "ai-keys.json");
}

function readKeyFile(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeKeyFile(file, keys) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(keys), { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, file);
}

/**
 * Electron 45 deprecates the synchronous safeStorage helpers. Prefer the async
 * pair when present and keep the sync path only as a fallback for older
 * runtimes; the fallback keeps keys usable, the async path keeps stderr clean.
 */
async function encryptWithKeychain(value, safeStorage) {
  try {
    if (typeof safeStorage.isAsyncEncryptionAvailable === "function") {
      if (await safeStorage.isAsyncEncryptionAvailable()) {
        const buffer = await safeStorage.encryptStringAsync(value);
        return `enc:${buffer.toString("base64")}`;
      }
      return null;
    }
    if (typeof safeStorage.isEncryptionAvailable === "function" && safeStorage.isEncryptionAvailable()) {
      return `enc:${safeStorage.encryptString(value).toString("base64")}`;
    }
  } catch {}
  return null;
}

async function encodeKey(value, safeStorage) {
  if (safeStorage) {
    const encrypted = await encryptWithKeychain(value, safeStorage);
    if (encrypted) return encrypted;
  }
  // No OS keychain: obfuscated, not encrypted. The UI says so instead of
  // pretending the key is protected.
  return `raw:${Buffer.from(value, "utf8").toString("base64")}`;
}

async function decodeKey(stored, safeStorage) {
  if (typeof stored !== "string" || !stored) return "";
  if (stored.startsWith("enc:")) {
    if (!safeStorage) return "";
    const buffer = Buffer.from(stored.slice(4), "base64");
    try {
      if (typeof safeStorage.decryptStringAsync === "function") {
        return await safeStorage.decryptStringAsync(buffer);
      }
      return safeStorage.decryptString(buffer);
    } catch {
      return "";
    }
  }
  if (stored.startsWith("raw:")) {
    try {
      return Buffer.from(stored.slice(4), "base64").toString("utf8");
    } catch {
      return "";
    }
  }
  return "";
}

function keyStatus(file) {
  const keys = readKeyFile(file);
  const out = {};
  for (const id of Object.keys(keys)) out[id] = Boolean(keys[id]);
  return out;
}

async function setKey(file, safeStorage, providerId, key) {
  if (typeof providerId !== "string" || !PROVIDERS[providerId]) return false;
  const value = typeof key === "string" ? key.trim() : "";
  if (!value || value.length > 8192) return false;
  const keys = readKeyFile(file);
  keys[providerId] = await encodeKey(value, safeStorage);
  writeKeyFile(file, keys);
  return true;
}

function clearKey(file, providerId) {
  if (typeof providerId !== "string") return false;
  const keys = readKeyFile(file);
  if (!(providerId in keys)) return false;
  delete keys[providerId];
  writeKeyFile(file, keys);
  return true;
}

async function getKey(file, safeStorage, providerId) {
  const keys = readKeyFile(file);
  return decodeKey(keys[providerId], safeStorage);
}

module.exports = {
  AIError,
  PROVIDERS,
  DEFAULT_TIMEOUT_MS,
  MAX_TOKENS_CAP,
  chat,
  cancel,
  listModels,
  normalizeRequest,
  normalizeModelList,
  buildRequest,
  parseResponse,
  readSSE,
  streamDelta,
  streamUsage,
  isPrivateHost,
  fixedTemperature,
  keysPath,
  keyStatus,
  setKey,
  clearKey,
  getKey,
};
