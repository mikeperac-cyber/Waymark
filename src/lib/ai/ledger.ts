/**
 * Local spend ledger for BYOK calls.
 *
 * Token counts come from the provider when it reports them and are estimated
 * from character counts otherwise. Prices are list prices per million tokens
 * and are only ever used to show an estimate — no billing decision depends on
 * them. Local runtimes cost nothing.
 */
import type { AIUsageEntry } from "../types";
import { getProvider } from "./providers";

export interface Price {
  input: number;
  output: number;
}

/**
 * Rough USD list prices per 1M tokens, by provider. Model-level pricing varies
 * within a provider, so this is deliberately an estimate band: it is accurate
 * enough to warn someone that a habit costs $4 a week, which is the point.
 */
const PRICES: Record<string, Price> = {
  openai: { input: 0.15, output: 0.6 },
  anthropic: { input: 3, output: 15 },
  google: { input: 0.3, output: 2.5 },
  "azure-openai": { input: 0.15, output: 0.6 },
  openrouter: { input: 1, output: 3 },
  groq: { input: 0.1, output: 0.1 },
  mistral: { input: 0.1, output: 0.3 },
  cohere: { input: 0.15, output: 0.6 },
  deepseek: { input: 0.27, output: 1.1 },
  xai: { input: 0.3, output: 0.5 },
  together: { input: 0.2, output: 0.6 },
  fireworks: { input: 0.2, output: 0.6 },
  perplexity: { input: 1, output: 1 },
  cerebras: { input: 0.1, output: 0.1 },
  deepinfra: { input: 0.1, output: 0.3 },
  hyperbolic: { input: 0.2, output: 0.2 },
  nebius: { input: 0.2, output: 0.6 },
};

/** Approximate tokens when a provider omits usage: ~4 characters per token. */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.round(text.length / 4));
}

/** Estimated cost in USD, or null when the provider has no list price. */
export function estimateCost(providerId: string, inputTokens: number, outputTokens: number): number | null {
  if (getProvider(providerId)?.local) return 0;
  const price = PRICES[providerId];
  if (!price) return null;
  return (inputTokens / 1_000_000) * price.input + (outputTokens / 1_000_000) * price.output;
}

export function formatUsd(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value === 0) return "$0";
  if (value < 0.01) return `$${value.toFixed(4)}`;
  if (value < 1) return `$${value.toFixed(3)}`;
  return `$${value.toFixed(2)}`;
}

export interface UsageSummary {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  /** Sum of known estimates; null when nothing in range has a list price. */
  cost: number | null;
  todayCost: number | null;
  todayCalls: number;
  lastAt: string | null;
  /** Calls whose endpoint has no list price (a custom gateway, a proxy). */
  unknownCostCalls: number;
}

function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

/** Totals over the ledger, split into all-time and today (local date prefix). */
export function usageSummary(entries: AIUsageEntry[], todayKey: string): UsageSummary {
  let inputTokens = 0;
  let outputTokens = 0;
  let cost: number | null = null;
  let todayCost: number | null = null;
  let todayCalls = 0;
  let lastAt: string | null = null;
  let unknownCostCalls = 0;

  for (const entry of entries) {
    inputTokens += entry.inputTokens || 0;
    outputTokens += entry.outputTokens || 0;
    // A resolved cost on the entry wins; older entries fall back to the table.
    const entryCost =
      entry.costUsd === undefined
        ? estimateCost(entry.providerId, entry.inputTokens || 0, entry.outputTokens || 0)
        : entry.costUsd;
    if (entryCost !== null) {
      cost = (cost ?? 0) + entryCost;
      if (dayKey(entry.at) === todayKey) todayCost = (todayCost ?? 0) + entryCost;
    } else {
      unknownCostCalls += 1;
    }
    if (dayKey(entry.at) === todayKey) todayCalls += 1;
    if (!lastAt || entry.at > lastAt) lastAt = entry.at;
  }

  return {
    calls: entries.length,
    inputTokens,
    outputTokens,
    cost,
    todayCost,
    todayCalls,
    lastAt,
    unknownCostCalls,
  };
}

/** One-line summary for the Studio header and the Settings section. */
export function describeUsage(summary: UsageSummary): string {
  if (!summary.calls) return "No AI calls yet on this machine.";
  const tokens = `${formatCount(summary.inputTokens + summary.outputTokens)} tokens`;
  const spend =
    summary.cost === null
      ? "cost unknown for this endpoint"
      : `≈ ${formatUsd(summary.cost)}${summary.unknownCostCalls > 0 ? " (some calls unpriced)" : ""}`;
  return `${summary.calls} call${summary.calls === 1 ? "" : "s"} · ${tokens} · ${spend}`;
}

export function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}
