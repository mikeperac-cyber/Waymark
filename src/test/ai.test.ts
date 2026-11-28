import { describe, expect, it } from "vitest";
import {
  AI_PROVIDERS,
  CUSTOM_PROVIDER_ID,
  defaultModelFor,
  getProvider,
  providerProblem,
  resolvedBaseUrl,
} from "@/lib/ai/providers";
import { extractJson } from "@/lib/ai/client";
import {
  asDate,
  asPriority,
  asStringArray,
  asTags,
  buildCapturePrompt,
  buildPlanPrompt,
  relatedCandidates,
  workspaceSnapshot,
} from "@/lib/ai/prompts";
import { AI_FEATURES } from "@/lib/ai/features";
import { emptyWorkspace } from "@/lib/store";
import { today } from "@/lib/dates";

describe("AI provider registry", () => {
  it("ships at least 15 providers with unique ids", () => {
    expect(AI_PROVIDERS.length).toBeGreaterThanOrEqual(15);
    const ids = AI_PROVIDERS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("includes a custom OpenAI-compatible provider and local runtimes", () => {
    expect(getProvider(CUSTOM_PROVIDER_ID)?.kind).toBe("openai");
    expect(AI_PROVIDERS.some((p) => p.id === "ollama" && p.local)).toBe(true);
    expect(AI_PROVIDERS.some((p) => p.id === "openai-compatible" && p.kind === "openai")).toBe(true);
  });

  it("every provider has a label and either a model hint or a free model field", () => {
    for (const provider of AI_PROVIDERS) {
      expect(provider.label.length).toBeGreaterThan(0);
      expect(provider.kind === "openai" || provider.kind === "anthropic" || provider.kind === "google" || provider.kind === "azure" || provider.kind === "cohere").toBe(true);
      expect(typeof provider.requiresKey).toBe("boolean");
    }
    expect(defaultModelFor("openai")).toBeTruthy();
    expect(defaultModelFor("custom")).toBe("");
  });

  it("resolves base URLs with override and trims trailing slashes", () => {
    expect(resolvedBaseUrl("openai", "")).toBe("https://api.openai.com/v1");
    expect(resolvedBaseUrl("custom", "https://example.test/v1/")).toBe("https://example.test/v1");
  });

  it("reports what is missing before a request is attempted", () => {
    expect(providerProblem("unknown", "m", "")).toContain("provider");
    expect(providerProblem("openai", "", "")).toContain("model");
    expect(providerProblem("custom", "m", "")).toContain("base URL");
    expect(providerProblem("openai", "gpt-4o-mini", "")).toBeNull();
    expect(providerProblem("azure-openai", "gpt-4o-mini", "")).toContain("base URL");
  });
});

describe("extractJson", () => {
  it("parses plain JSON", () => {
    expect(extractJson<{ ok: boolean }>('{"ok":true}')).toEqual({ ok: true });
  });

  it("parses fenced JSON with a preamble", () => {
    const text = 'Sure!\n```json\n{"title":"Buy milk","tags":["home"]}\n```\nHope that helps.';
    expect(extractJson<{ title: string }>(text)?.title).toBe("Buy milk");
  });

  it("handles braces and quotes inside strings", () => {
    const text = 'Result: {"summary":"He said \\"use } carefully\\"","n":1} trailing';
    expect(extractJson<{ summary: string; n: number }>(text)).toEqual({
      summary: 'He said "use } carefully"',
      n: 1,
    });
  });

  it("parses a top-level array", () => {
    expect(extractJson<number[]>("noise [1,2,3] noise")).toEqual([1, 2, 3]);
  });

  it("returns null for unusable output", () => {
    expect(extractJson("I cannot help with that.")).toBeNull();
    expect(extractJson("")).toBeNull();
    expect(extractJson('{"unterminated": ')).toBeNull();
  });
});

describe("prompt builders", () => {
  it("keeps the user's words and asks for JSON in smart capture", () => {
    const messages = buildCapturePrompt("call the dentist friday 3pm #health");
    expect(messages).toHaveLength(2);
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).toMatch(/JSON/i);
    expect(messages[1]?.content).toContain("call the dentist friday 3pm #health");
    expect(messages[1]?.content).toContain(today());
  });

  it("lists task ids so the planner cannot invent them", () => {
    const workspace = emptyWorkspace();
    const task = {
      id: "task-1",
      title: "Write the report",
      details: "",
      status: "todo" as const,
      priority: "high" as const,
      dueDate: null,
      parent: null,
      completedAt: null,
      subtasks: [],
      dependencies: [],
      recurrence: "none" as const,
      tags: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      archivedAt: null,
    };
    const messages = buildPlanPrompt([task], "09:00", "17:00");
    expect(messages[1]?.content).toContain("id=task-1");
    expect(messages[1]?.content).toContain("09:00");
  });

  it("caps the workspace snapshot", () => {
    const workspace = emptyWorkspace();
    for (let i = 0; i < 200; i++) {
      workspace.notes.push({
        id: `n${i}`,
        title: `Note ${i} ${"x".repeat(40)}`,
        body: "body",
        pinned: false,
        tags: [],
        parent: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        archivedAt: null,
      });
    }
    const snapshot = workspaceSnapshot(workspace, 500);
    expect(snapshot.length).toBeLessThanOrEqual(500);
    expect(snapshot).toContain("Today is");
  });
});

describe("related candidate shortlist", () => {
  it("finds items that share meaningful words and skips the seed", () => {
    const workspace = emptyWorkspace();
    const base = {
      tags: [] as string[],
      parent: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      archivedAt: null,
    };
    workspace.notes.push(
      { ...base, id: "seed", title: "Postgres backup strategy", body: "nightly restore drill", pinned: false },
      { ...base, id: "near", title: "Restore drill notes", body: "postgres backup restore steps", pinned: false },
      { ...base, id: "far", title: "Grocery list", body: "milk eggs bread", pinned: false },
    );
    const matches = relatedCandidates(workspace, { type: "note", id: "seed" });
    expect(matches[0]?.id).toBe("near");
    expect(matches.some((m) => m.id === "seed")).toBe(false);
    expect(matches.some((m) => m.id === "far")).toBe(false);
  });
});

describe("result normalisation", () => {
  it("normalises tags, arrays, dates and priorities", () => {
    expect(asTags([" Health ", "#Deep Work", "deep work", "!!!", 7], 6)).toEqual(["health", "deep-work"]);
    expect(asStringArray(["a", "", "a", "b"], 5)).toEqual(["a", "b"]);
    expect(asDate("2026-02-31")).toBe("2026-02-31");
    expect(asDate("next friday")).toBeNull();
    expect(asPriority("urgent")).toBe("urgent");
    expect(asPriority("whatever")).toBe("medium");
  });
});

describe("AI feature catalogue", () => {
  it("contains exactly the ten premium features with unique ids", () => {
    expect(AI_FEATURES).toHaveLength(10);
    expect(new Set(AI_FEATURES.map((f) => f.id)).size).toBe(10);
    for (const feature of AI_FEATURES) {
      expect(feature.description.length).toBeGreaterThan(30);
    }
  });
});
