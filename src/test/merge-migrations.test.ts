import { beforeEach, describe, expect, it } from "vitest";
import { describeMerge, mergeWorkspaces } from "@/lib/merge";
import { emptyWorkspace, useStore } from "@/lib/store";
import { WORKSPACE_VERSION, migrateWorkspace } from "@/lib/migrations";
import { DEFAULT_SETTINGS, type LinkItem, type Task, type WorkspaceData } from "@/lib/types";

function link(id: string, updatedAt: string, title = id): LinkItem {
  return {
    id,
    url: `https://example.com/${id}`,
    title,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt,
    tags: [],
    toolIds: [],
    visits: 0,
    lastVisitedAt: null,
    status: "inbox",
    favorite: false,
    parent: null,
    archivedAt: null,
    description: "",
    notes: "",
    preview: "",
  } as LinkItem;
}

function task(id: string, updatedAt: string): Task {
  return {
    id,
    title: id,
    status: "todo",
    priority: "medium",
    dueDate: null,
    parent: null,
    tags: [],
    subtasks: [],
    dependencies: [],
    recurrence: "none",
    recurrenceGroupId: null,
    timeSpentMinutes: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt,
    archivedAt: null,
    completedAt: null,
    notes: "",
    details: "",
  } as unknown as Task;
}

function workspace(partial: Partial<WorkspaceData>): WorkspaceData {
  return {
    version: WORKSPACE_VERSION,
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
    settings: { ...DEFAULT_SETTINGS },
    dismissedMatches: [],
    onboarded: true,
    ...partial,
  };
}

describe("mergeWorkspaces", () => {
  it("adds items that only exist in the incoming copy", () => {
    const local = workspace({ links: [link("a", "2026-01-02T00:00:00.000Z")] });
    const incoming = workspace({ links: [link("b", "2026-01-02T00:00:00.000Z")] });
    const { data, stats } = mergeWorkspaces(local, incoming);
    expect(data.links.map((l) => l.id)).toEqual(["a", "b"]);
    expect(stats.added).toBe(1);
  });

  it("never deletes a local item missing from the incoming copy", () => {
    const local = workspace({ links: [link("a", "2026-01-02T00:00:00.000Z"), link("b", "2026-01-02T00:00:00.000Z")] });
    const { data, stats } = mergeWorkspaces(local, workspace({}));
    expect(data.links).toHaveLength(2);
    expect(stats.added).toBe(0);
  });

  it("takes the newer version of a shared item", () => {
    const local = workspace({ links: [link("a", "2026-01-02T00:00:00.000Z", "old")] });
    const incoming = workspace({ links: [link("a", "2026-02-02T00:00:00.000Z", "new")] });
    expect(mergeWorkspaces(local, incoming).data.links[0]!.title).toBe("new");
    expect(mergeWorkspaces(incoming, local).data.links[0]!.title).toBe("new");
  });

  it("keeps the local copy when it is already newer", () => {
    const local = workspace({ tasks: [task("t", "2026-03-01T00:00:00.000Z")] });
    const incoming = workspace({ tasks: [task("t", "2026-02-01T00:00:00.000Z")] });
    const { stats } = mergeWorkspaces(local, incoming);
    expect(stats.updated).toBe(0);
    expect(stats.kept).toBe(1);
  });

  it("keeps local preferences and unions dismissed matches", () => {
    const local = workspace({ dismissedMatches: ["x"] });
    local.settings = { ...local.settings, theme: "dark" };
    const incoming = workspace({ dismissedMatches: ["y"] });
    incoming.settings = { ...incoming.settings, theme: "light" };
    const { data } = mergeWorkspaces(local, incoming);
    expect(data.settings.theme).toBe("dark");
    expect([...data.dismissedMatches].sort()).toEqual(["x", "y"]);
  });

  it("describes the outcome for the dialog", () => {
    expect(describeMerge({ byCollection: {} as never, added: 2, updated: 1, kept: 0 })).toBe(
      "2 added, 1 updated.",
    );
    expect(describeMerge({ byCollection: {} as never, added: 0, updated: 0, kept: 3 })).toContain(
      "No changes",
    );
  });

  it("merges a full-size collection in linear time", () => {
    const size = 20_000;
    const local = workspace({
      links: Array.from({ length: size }, (_, i) => link(`l${i}`, "2026-01-01T00:00:00.000Z")),
    });
    const incoming = workspace({
      links: Array.from({ length: size }, (_, i) => link(`l${i}`, "2026-02-01T00:00:00.000Z")),
    });
    const started = Date.now();
    const { data, stats } = mergeWorkspaces(local, incoming);
    expect(data.links).toHaveLength(size);
    expect(stats.updated).toBe(size);
    // Quadratic scanning took tens of seconds at this size and read as a hang.
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe("importWorkspace", () => {
  beforeEach(() => {
    (globalThis as any).localStorage.clear();
    useStore.setState({ data: emptyWorkspace(), undoStack: [], hydrated: true, loadError: null });
  });

  it("merges an imported backup instead of replacing the workspace", async () => {
    const mine = useStore.getState().addLink({ url: "https://mine.example", title: "mine" });
    const backup = { ...emptyWorkspace(), links: [link("imported", "2026-02-01T00:00:00.000Z", "imported")] };
    // jsdom's Blob has no `text()`, so hand the store the one method it uses.
    const json = JSON.stringify({ app: "waymark", data: backup });
    const file = { text: async () => json } as unknown as File;

    await expect(useStore.getState().importWorkspace(file)).resolves.toBe(true);
    const ids = useStore.getState().data.links.map((l) => l.id);
    expect(ids).toContain(mine.id);
    expect(ids).toContain("imported");
  });
});

describe("migrateWorkspace", () => {
  it("upgrades a version-1 workspace and fills later collections", () => {
    const legacy = { version: 1, links: [], tools: [], tasks: [], notes: [], reminders: [], docs: [] };
    const { data, from, to, applied } = migrateWorkspace(legacy);
    expect(from).toBe(1);
    expect(to).toBe(WORKSPACE_VERSION);
    expect(applied).toEqual(["habits, comparisons and focus sessions"]);
    expect(data.habits).toEqual([]);
    expect(data.toolComparisons).toEqual([]);
    expect(data.version).toBe(WORKSPACE_VERSION);
  });

  it("treats an unversioned file as the oldest format", () => {
    const { data, from } = migrateWorkspace({ links: [{ id: "a" }] });
    expect(from).toBe(0);
    expect(data.tasks).toEqual([]);
    expect(data.links).toHaveLength(1);
  });

  it("refuses a workspace from a newer build instead of coercing it down", () => {
    expect(() => migrateWorkspace({ version: WORKSPACE_VERSION + 1, links: [] })).toThrow(
      /newer version of Waymark/,
    );
  });

  it("rejects things that are not workspaces", () => {
    expect(() => migrateWorkspace(null)).toThrow();
    expect(() => migrateWorkspace([])).toThrow();
  });
});
