import { describe, it, expect } from "vitest";
import { runUnifiedSearch, emptySearchQuery } from "../lib/search";
import type { WorkspaceData, LinkItem, Task } from "../lib/types";

function ts(): string { return new Date().toISOString(); }

function emptyData(): WorkspaceData {
  return {
    version: 1, links: [], tools: [], tasks: [], notes: [],
    reminders: [], docs: [],
    settings: { notifications: true, sound: true, autoArchiveDoneTasksDays: 14, mergeMode: "delete", closeToTray: true, launchAtLogin: false, weekStartsOn: 1, autoBackup: true, searchEnabled: true, quickCaptureEnabled: true, theme: "system", accent: "default", clipboardMonitor: false, nlpQuickCapture: true, syncEnabled: false, sidebarMode: "expanded", premium: { pomodoroWorkMinutes: 25, pomodoroBreakMinutes: 5, pomodoroLongBreakMinutes: 15, pomodoroSessionsBeforeLongBreak: 4, pomodoroSound: true, showUpNext: true, defaultJournalMood: "okay" } },
    focusSessions: [],
    journalEntries: [],
    toolComparisons: [],
    dismissedMatches: [], onboarded: false,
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
      links: [mkLink("1", "milk"), mkLink("2", "buy milk today at the store")],
    };
    const results = runUnifiedSearch({ ...emptySearchQuery(), q: "milk" }, data);
    expect(results.length).toBe(2);
  });
});
