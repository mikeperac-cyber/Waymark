import { describe, it, expect } from "vitest";
import { runUnifiedSearch, emptySearchQuery, parseSearchQuery } from "../lib/search";
import type { WorkspaceData, LinkItem, Task } from "../lib/types";

function ts(): string { return new Date().toISOString(); }

function emptyData(): WorkspaceData {
  return {
    version: 1, links: [], tools: [], tasks: [], notes: [],
    reminders: [], docs: [],
    settings: { notifications: true, sound: true, autoArchiveDoneTasksDays: 14, mergeMode: "delete", closeToTray: true, launchAtLogin: false, weekStartsOn: 1, autoBackup: true, searchEnabled: true, quickCaptureEnabled: true, theme: "system", accent: "default", clipboardMonitor: false, nlpQuickCapture: true, syncEnabled: false, sidebarMode: "expanded", premium: { pomodoroWorkMinutes: 25, pomodoroBreakMinutes: 5, pomodoroLongBreakMinutes: 15, pomodoroSessionsBeforeLongBreak: 4, pomodoroSound: true, showUpNext: true, defaultJournalMood: "okay" }, ai: { enabled: false, providerId: "openai", model: "gpt-4o-mini", baseUrl: "", temperature: 0.4, maxTokens: 1200, concise: true, streaming: true, perFeatureModel: {} } },
    focusSessions: [],
    journalEntries: [],
    toolComparisons: [],
    dismissedMatches: [], onboarded: false,
    habits: [],
    aiUsage: [],
    aiOutputs: [],
    aiConversations: [],
  };
}

function mkLink(id: string, title: string, tags: string[] = []): LinkItem {
  return { id, url: `https://${id}.com`, title, description: "", tags, status: "inbox", favorite: false, toolIds: [], visits: 0, lastVisitedAt: null, createdAt: ts(), updatedAt: ts(), archivedAt: null };
}

function mkTask(id: string, title: string): Task {
  return { id, title, details: "", status: "todo", priority: "medium", dueDate: null, parent: null, completedAt: null, subtasks: [], dependencies: [], recurrence: "none", tags: [], createdAt: ts(), updatedAt: ts(), archivedAt: null };
}

describe("runUnifiedSearch", () => {
  it("returns empty for blank query", () => {
    expect(runUnifiedSearch(emptySearchQuery(), emptyData())).toHaveLength(0);
  });

  it("finds single-token match in link title", () => {
    const data = { ...emptyData(), links: [mkLink("1", "React Documentation")] };
    const results = runUnifiedSearch({ ...emptySearchQuery(), q: "react" }, data);
    expect(results).toHaveLength(1);
    expect(results[0]!.type).toBe("link");
  });

  it("finds match in tags", () => {
    const data = { ...emptyData(), links: [mkLink("1", "Example", ["javascript"])] };
    const results = runUnifiedSearch({ ...emptySearchQuery(), q: "javascript" }, data);
    expect(results).toHaveLength(1);
  });

  it("multi-token: matches items with both tokens", () => {
    const data = {
      ...emptyData(),
      tasks: [mkTask("1", "Review the React documentation"), mkTask("2", "Buy milk")],
    };
    const results = runUnifiedSearch({ ...emptySearchQuery(), q: "react documentation" }, data);
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0]!.title).toContain("React");
  });

  it("applies scope filter", () => {
    const data = {
      ...emptyData(),
      links: [mkLink("1", "Test item")],
      tasks: [mkTask("2", "Test task")],
    };
    const results = runUnifiedSearch({ ...emptySearchQuery(), q: "test", scope: "links" }, data);
    expect(results.every((r) => r.type === "link")).toBe(true);
  });

  it("sorts by relevance by default", () => {
    const data = {
      ...emptyData(),
      tasks: [mkTask("1", "Documentation for react hooks"), mkTask("2", "react documentation site")],
    };
    const results = runUnifiedSearch({ ...emptySearchQuery(), q: "react documentation" }, data);
    expect(results.length).toBe(2);
    // The exact-phrase item earns the phrase bonus and must rank first.
    expect(results[0]!.id).toBe("2");
  });

  it("matches a stopword-only query via substring fallback", () => {
    const data = { ...emptyData(), tasks: [mkTask("1", "the final frontier")] };
    const results = runUnifiedSearch({ ...emptySearchQuery(), q: "the" }, data);
    expect(results).toHaveLength(1);
  });

  it("filters results by tags in the query", () => {
    const data = {
      ...emptyData(),
      links: [mkLink("1", "React docs", ["frontend"]), mkLink("2", "Node guide", ["backend"])],
    };
    const results = runUnifiedSearch({ ...emptySearchQuery(), q: "docs guide", tags: ["frontend"] }, data);
    expect(results).toHaveLength(1);
    expect(results[0]!.title).toBe("React docs");
  });

  it("parses operators out of the free text", () => {
    expect(parseSearchQuery('tag:work type:task "exact phrase" -old react')).toEqual({
      text: "react",
      phrases: ["exact phrase"],
      tags: ["work"],
      types: ["task"],
      excluded: ["old"],
    });
  });

  it("supports a filter-only tag query", () => {
    const data = {
      ...emptyData(),
      links: [mkLink("1", "React docs", ["frontend"]), mkLink("2", "Node guide", ["backend"])],
    };
    const results = runUnifiedSearch({ ...emptySearchQuery(), q: "tag:frontend" }, data);
    expect(results.map((r) => r.title)).toEqual(["React docs"]);
  });

  it("limits results to an inline type operator", () => {
    const data = {
      ...emptyData(),
      links: [mkLink("1", "Shared word")],
      tasks: [mkTask("2", "Shared word task")],
    };
    const results = runUnifiedSearch({ ...emptySearchQuery(), q: "shared type:task" }, data);
    expect(results.every((r) => r.type === "task")).toBe(true);
    expect(results).toHaveLength(1);
  });

  it("requires quoted phrases and drops excluded words", () => {
    const data = {
      ...emptyData(),
      tasks: [
        mkTask("1", "React documentation review"),
        mkTask("2", "React docs archive"),
        mkTask("3", "Documentation for React"),
      ],
    };
    const phrase = runUnifiedSearch({ ...emptySearchQuery(), q: '"react documentation"' }, data);
    expect(phrase.map((r) => r.id)).toEqual(["1"]);
    const excluded = runUnifiedSearch({ ...emptySearchQuery(), q: "react -archive" }, data);
    expect(excluded.map((r) => r.id).sort()).toEqual(["1", "3"]);
  });
});
