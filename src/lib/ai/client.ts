import { bridge } from "../platform";
import { useStore } from "../store";
import type { AISettings } from "../types";
import { getProvider, providerProblem, resolvedBaseUrl } from "./providers";
import { estimateCost, estimateTokens } from "./ledger";

export interface AIMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatOptions {
  messages: AIMessage[];
  /** Lower temperature for structured extraction, higher for writing. */
  temperature?: number;
  maxTokens?: number;
  /** Feature id, used for per-feature model overrides and the spend ledger. */
  feature?: string;
  /** Explicit model for this call, overriding the feature/default resolution. */
  model?: string;
  /** Receive text as it streams in. Supplying this enables streaming. */
  onDelta?: (text: string) => void;
}

export type ChatResult = { ok: true; text: string } | { ok: false; error: string };

export function aiSettings(): AISettings {
  return useStore.getState().data.settings.ai;
}

/** True when the user has picked a provider + model and turned AI on. */
export function aiReady(settings: AISettings = aiSettings()): boolean {
  return (
    settings.enabled &&
    providerProblem(settings.providerId, settings.model, settings.baseUrl) === null
  );
}

/** Human-readable reason AI cannot run yet, or null when it can. */
export function aiBlocker(settings: AISettings = aiSettings()): string | null {
  if (!bridge()?.aiChat) return "AI features run in the Waymark desktop app.";
  if (!settings.enabled) return "AI features are turned off. Enable them in Settings → AI.";
  return providerProblem(settings.providerId, settings.model, settings.baseUrl);
}

/** The model a feature will actually use: its override, else the default. */
export function modelForFeature(settings: AISettings, feature?: string): string {
  const override = feature ? settings.perFeatureModel?.[feature] : "";
  return (override || settings.model).trim();
}

/**
 * The model for one editor action tier.
 *
 * `write` remains the single fallback so an existing per-feature override keeps
 * working; `write:fast` and `write:deep` let one action run on a cheap model
 * and another on the strong one without changing the whole feature.
 */
export function tierModel(settings: AISettings, tier: "fast" | "standard" | "deep"): string {
  const key = `write:${tier}`;
  const override = settings.perFeatureModel?.[key] || settings.perFeatureModel?.["write"] || "";
  return (override || settings.model).trim();
}

/* ---------- Streaming plumbing ---------- */

const deltaHandlers = new Map<string, (text: string) => void>();
let listening = false;
let sequence = 0;
let activeRequestId: string | null = null;

function ensureDeltaListener(): void {
  const desktop = bridge();
  if (listening || !desktop?.onAiDelta) return;
  listening = true;
  desktop.onAiDelta(({ requestId, text }) => {
    deltaHandlers.get(requestId)?.(text);
  });
}

function newRequestId(): string {
  sequence += 1;
  return `ai-${Date.now().toString(36)}-${sequence}`;
}

/** Stop the request that is currently streaming, if any. */
export function cancelCurrent(): void {
  const id = activeRequestId;
  activeRequestId = null;
  if (!id) return;
  void bridge()?.aiCancel?.(id);
}

export function hasActiveRequest(): boolean {
  return activeRequestId !== null;
}

/* ---------- Chat ---------- */

/**
 * One completion. The main process owns the HTTP request so the API key never
 * reaches page JavaScript and no CORS rules apply. When `onDelta` is supplied
 * and the provider supports it, text streams instead of arriving all at once.
 */
export async function chat(options: ChatOptions): Promise<ChatResult> {
  const settings = aiSettings();
  const blocker = aiBlocker(settings);
  if (blocker) return { ok: false, error: blocker };

  const desktop = bridge();
  if (!desktop?.aiChat) return { ok: false, error: "AI features run in the Waymark desktop app." };
  if (!options.messages.some((m) => m.role === "user")) {
    return { ok: false, error: "Nothing to send." };
  }

  const feature = options.feature ?? "chat";
  const model = options.model?.trim() || modelForFeature(settings, feature);
  const promptChars = options.messages.reduce((sum, m) => sum + m.content.length, 0);
  const requestId = options.onDelta ? newRequestId() : undefined;
  const started = Date.now();

  if (requestId && options.onDelta) {
    ensureDeltaListener();
    deltaHandlers.set(requestId, options.onDelta);
    activeRequestId = requestId;
  }

  try {
    const result = await desktop.aiChat({
      providerId: settings.providerId,
      model,
      baseUrl: resolvedBaseUrl(settings.providerId, settings.baseUrl),
      temperature: clamp(options.temperature ?? settings.temperature, 0, 2),
      maxTokens: Math.round(clamp(options.maxTokens ?? settings.maxTokens, 64, 32768)),
      messages: options.messages.map((m) => ({ role: m.role, content: m.content })),
      ...(requestId ? { requestId } : {}),
    });
    if (!result || result.ok !== true) {
      return { ok: false, error: result?.error || "The provider did not answer." };
    }
    const text = (result.text ?? "").trim();
    if (!text) return { ok: false, error: "The model returned an empty response." };

    recordUsage({
      feature,
      providerId: settings.providerId,
      model,
      inputTokens: result.usage?.inputTokens || estimateTokens(options.messages.map((m) => m.content).join("\n")),
      outputTokens: result.usage?.outputTokens || estimateTokens(text),
      ms: Date.now() - started,
    });

    return { ok: true, text };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "The AI request failed.",
    };
  } finally {
    if (requestId) {
      deltaHandlers.delete(requestId);
      if (activeRequestId === requestId) activeRequestId = null;
    }
  }
}

function recordUsage(entry: {
  feature: string;
  providerId: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  ms: number;
}): void {
  const state = useStore.getState();
  // Guarded so pure helpers stay importable in tests without a mounted store.
  if (typeof state.logAIUsage !== "function") return;
  const inputTokens = promptCharsSafe(entry.inputTokens);
  const outputTokens = promptCharsSafe(entry.outputTokens);
  state.logAIUsage({
    ...entry,
    inputTokens,
    outputTokens,
    // Resolve the price now: a custom gateway resolves to null (unknown), never
    // to NaN, and the entry keeps that answer even if the price table changes.
    costUsd: estimateCost(entry.providerId, inputTokens, outputTokens),
  });
}

function promptCharsSafe(n: number): number {
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/**
 * Pull the first complete JSON object/array out of a model response.
 * Providers differ on fences, preambles and trailing prose, so this scans for
 * a balanced value instead of trusting `JSON.parse` on the whole string.
 */
export function extractJson<T>(raw: string): T | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const text = raw.replace(/^\uFEFF/, "").trim();

  const direct = tryParse<T>(text);
  if (direct !== null) return direct;

  // Strip markdown fences, keeping their contents.
  const fenced = text.replace(/```(?:json|JSON)?\s*([\s\S]*?)```/g, "$1");
  const fromFence = tryParse<T>(fenced.trim());
  if (fromFence !== null) return fromFence;

  for (let start = 0; start < text.length; start++) {
    const ch = text[start];
    if (ch !== "{" && ch !== "[") continue;
    const end = matchBracket(text, start);
    if (end === -1) continue;
    const parsed = tryParse<T>(text.slice(start, end + 1));
    if (parsed !== null) return parsed;
  }
  return null;
}

function tryParse<T>(text: string): T | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/** Index of the closer that balances the opener at `start`, or -1. */
function matchBracket(text: string, start: number): number {
  const open = text[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export type JsonResult<T> = { ok: true; value: T } | { ok: false; error: string };

/** Completion whose response must be JSON; parses and reports a readable error. */
export async function chatJson<T>(options: ChatOptions): Promise<JsonResult<T>> {
  const result = await chat(options);
  if (!result.ok) return result;
  const value = extractJson<T>(result.text);
  if (value === null) {
    return {
      ok: false,
      error: "The model did not return usable JSON. Try again or pick a stronger model.",
    };
  }
  return { ok: true, value };
}

/** Friendly provider name for status lines. */
export function activeProviderLabel(settings: AISettings = aiSettings()): string {
  return getProvider(settings.providerId)?.label ?? settings.providerId;
}

function clamp(n: number, min: number, max: number): number {
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
}
