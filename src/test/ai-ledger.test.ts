import { describe, expect, it } from "vitest";
import {
  describeUsage,
  estimateCost,
  estimateTokens,
  formatUsd,
  usageSummary,
} from "@/lib/ai/ledger";
import { modelForFeature } from "@/lib/ai/client";
import { AI_INLINE_ACTIONS, AI_FEATURES, inlineActionsFor } from "@/lib/ai/features";
import { contextPreview } from "@/lib/ai/prompts";
import { DEFAULT_AI_SETTINGS, type AIUsageEntry, type WorkspaceData } from "@/lib/types";

function entry(over: Partial<AIUsageEntry> = {}): AIUsageEntry {
  return {
    id: Math.random().toString(36).slice(2),
    at: "2026-11-28T10:00:00.000Z",
    feature: "enrich",
    providerId: "openai",
    model: "gpt-4o-mini",
    inputTokens: 1000,
    outputTokens: 500,
    ms: 900,
    ...over,
  };
}

function workspace(over: Partial<WorkspaceData> = {}): WorkspaceData {
  return {
    version: 1,
    links: [],
    tools: [],
    tasks: [],
    notes: [],
    reminders: [],
    docs: [],
    focusSessions: [],
    journalEntries: [],
    toolComparisons: [],
    habits: [],
    aiUsage: [],
    aiOutputs: [],
    aiConversations: [],
    settings: { ...({} as WorkspaceData["settings"]), ai: { ...DEFAULT_AI_SETTINGS } },
    dismissedMatches: [],
    onboarded: true,
    ...over,
  };
}

describe("usage ledger", () => {
  it("estimates tokens from text length", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("12345678")).toBe(2);
  });

  it("prices cloud providers, local runtimes and unknown gateways", () => {
    expect(estimateCost("openai", 1_000_000, 0)).toBeCloseTo(0.15, 5);
    expect(estimateCost("ollama", 1_000_000, 1_000_000)).toBe(0);
    expect(estimateCost("openai-compatible", 1_000, 1_000)).toBeNull();
  });

  it("formats small amounts without rounding them to zero", () => {
    expect(formatUsd(0)).toBe("$0");
    expect(formatUsd(0.00042)).toBe("$0.0004");
    expect(formatUsd(2.5)).toBe("$2.50");
  });

  it("splits today from the running total", () => {
    const summary = usageSummary(
      [entry(), entry({ at: "2026-11-27T23:00:00.000Z" })],
      "2026-11-28",
    );
    expect(summary.calls).toBe(2);
    expect(summary.todayCalls).toBe(1);
    expect(summary.inputTokens).toBe(2000);
    expect(summary.cost).toBeCloseTo(2 * (0.00015 + 0.0003), 6);
    expect(summary.todayCost).toBeCloseTo(0.00045, 6);
    expect(describeUsage(summary)).toMatch(/2 calls/);
  });

  it("says so when nothing has run", () => {
    expect(describeUsage(usageSummary([], "2026-11-28"))).toMatch(/No AI calls yet/);
  });
});

describe("per-feature models", () => {
  it("uses the feature override and falls back to the shared model", () => {
    const settings = { ...DEFAULT_AI_SETTINGS, model: "gpt-4o-mini", perFeatureModel: { write: "gpt-4o" } };
    expect(modelForFeature(settings, "write")).toBe("gpt-4o");
    expect(modelForFeature(settings, "enrich")).toBe("gpt-4o-mini");
    expect(modelForFeature(settings)).toBe("gpt-4o-mini");
  });
});

describe("inline actions", () => {
  it("offers only actions that fit the item type", () => {
    expect(inlineActionsFor("task").map((a) => a.id)).toContain("breakdown");
    expect(inlineActionsFor("task").map((a) => a.id)).not.toContain("enrich");
    expect(inlineActionsFor("note").map((a) => a.id)).toEqual(
      expect.arrayContaining(["enrich", "related", "write"]),
    );
    expect(AI_INLINE_ACTIONS.length).toBeGreaterThanOrEqual(4);
    expect(AI_FEATURES).toHaveLength(10);
  });
});

describe("context preview", () => {
  it("describes what each feature sends", () => {
    const write = contextPreview("write", workspace());
    expect(write.sendsWorkspace).toBe(false);
    const copilot = contextPreview("copilot", workspace());
    expect(copilot.sendsWorkspace).toBe(true);
    expect(copilot.lines.join(" ")).toMatch(/open tasks/);
  });
});
