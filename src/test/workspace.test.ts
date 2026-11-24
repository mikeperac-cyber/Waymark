import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { emptyWorkspace, useStore } from "@/lib/store";
import {
  findDuplicateLinks,
  findDuplicateTools,
  findDuplicateNotes,
  mergeLinks,
  mergeTools,
  pairKey,
  repointParents,
} from "@/lib/matching";
import { nextFire, addDays, startOfWeek } from "@/lib/dates";
import { parseBookmarkFile, exportBookmarksHtml, bookmarksToLinks } from "@/lib/bookmarks";
import { normalizeUrl, faviconUrl } from "@/lib/url";
import { collectTags } from "@/lib/store";
import { parseBackup, serializeWorkspace } from "@/lib/backup";
import { useAutoBackup } from "@/hooks/use-auto-backup";

beforeEach(() => {
  // Access through globalThis so we hit the live Web Storage installed in
  // setup.ts (a module-level `localStorage` binding would capture the value at
  // import time, before the shim is installed).
  (globalThis as any).localStorage.clear();
  useStore.setState({
    data: emptyWorkspace(),
    undoStack: [],
    hydrated: false,
    loadError: null,
    captureOpen: false,
  });
  // Clear any persistence block left over from a corrupt-load test.
  useStore.getState().dismissLoadError();
});

describe("Offline personal workspace", () => {
  it("reads saved work back after restarting the workspace", () => {
    useStore.getState().addLink({ url: "https://example.com/planner", title: "My planner" });
    useStore.setState({ data: emptyWorkspace(), hydrated: false });
    useStore.getState().hydrate();
    expect(useStore.getState().data.links[0]?.title).toBe("My planner");
  });

  it("archives, restores and undoes without losing a link", () => {
    const link = useStore.getState().addLink({ url: "https://example.com" });
    useStore.getState().archiveItem("link", link.id);
    expect(useStore.getState().data.links[0]?.archivedAt).toBeTruthy();
    useStore.getState().restoreItem("link", link.id);
    expect(useStore.getState().data.links[0]?.archivedAt).toBeNull();
    useStore.getState().deleteItem("link", link.id);
    useStore.getState().undo();
    expect(useStore.getState().data.links[0]?.id).toBe(link.id);
  });

  it("batches bulk link updates, archiving, and removal in a single undo step", () => {
    const a = useStore.getState().addLink({ url: "https://a.example.com" });
    const b = useStore.getState().addLink({ url: "https://b.example.com" });
    const stackBefore = useStore.getState().undoStack.length;

    useStore.getState().updateLinks([a.id, b.id], { status: "active" });
    expect(useStore.getState().undoStack.length).toBe(stackBefore + 1);
    expect(useStore.getState().data.links.every((l) => l.status === "active")).toBe(true);

    useStore.getState().archiveItems("link", [a.id, b.id]);
    expect(useStore.getState().undoStack.length).toBe(stackBefore + 2);
    expect(useStore.getState().data.links.every((l) => Boolean(l.archivedAt))).toBe(true);

    useStore.getState().removeItems("link", [a.id, b.id]);
    expect(useStore.getState().data.links).toHaveLength(0);
    useStore.getState().undo();
    expect(useStore.getState().data.links).toHaveLength(2);
  });

  it("keeps saved addresses away from third-party favicon services", () => {
    expect(faviconUrl("https://private.example.com/secret")).toBeNull();
  });

  it("guards task dependencies against duplicates and self-references", () => {
    const a = useStore.getState().addTask({ title: "A" });
    const b = useStore.getState().addTask({ title: "B" });
    useStore.getState().toggleTaskDependency(a.id, b.id, true);
    useStore.getState().toggleTaskDependency(a.id, b.id, true);
    useStore.getState().toggleTaskDependency(a.id, a.id, true);
    const taskA = useStore.getState().data.tasks.find((t) => t.id === a.id)!;
    expect(taskA.dependencies.map((d) => d.id)).toEqual([b.id]);
    useStore.getState().toggleTaskDependency(a.id, b.id, false);
    const cleared = useStore.getState().data.tasks.find((t) => t.id === a.id)!;
    expect(cleared.dependencies).toHaveLength(0);
  });

  it("deduplicates URLs within a single bulk add", () => {
    const added = useStore.getState().addLinks([
      { url: "https://dup.example.com" },
      { url: "https://dup.example.com" },
      { url: "https://other.example.com" },
    ]);
    expect(added).toBe(2);
    expect(useStore.getState().data.links).toHaveLength(2);
  });

  it("removes dangling dependencies when the depended task is deleted", () => {
    const a = useStore.getState().addTask({ title: "A" });
    const b = useStore.getState().addTask({ title: "B" });
    useStore.getState().toggleTaskDependency(b.id, a.id, true);
    useStore.getState().removeItems("task", [a.id]);
    const taskB = useStore.getState().data.tasks.find((t) => t.id === b.id)!;
    expect(taskB.dependencies).toHaveLength(0);
  });
});

describe("Matching and merging", () => {
  it("finds canonical duplicates and respects dismissal in either direction", () => {
    const a = useStore.getState().addLink({ url: "https://www.example.com/page?utm_source=test" });
    const b = useStore.getState().addLink({ url: "https://example.com/page" });
    expect(findDuplicateLinks([a, b], []).map((p) => p.kind)).toEqual(["exact"]);
    expect(findDuplicateLinks([a, b], [pairKey(b.id, a.id)])).toEqual([]);
    expect(normalizeUrl(a.url)).toBe(normalizeUrl(b.url));
  });

  it("combines visits and tool links while preserving attached notes", () => {
    const a = useStore
      .getState()
      .addLink({ url: "https://example.com", visits: 2, toolIds: ["tool-a"] });
    const b = useStore
      .getState()
      .addLink({ url: "https://example.com/", visits: 3, toolIds: ["tool-a", "tool-b"] });
    useStore.getState().addNote({ title: "Keep this", parent: { type: "link", id: b.id } });
    const merged = mergeLinks(a, b, {
      keepId: a.id,
      title: a.title,
      url: a.url,
      description: "",
      tags: ["work", "work"],
      status: a.status,
      favorite: false,
    });
    expect(merged.visits).toBe(5);
    expect(merged.toolIds).toEqual(["tool-a", "tool-b"]);
    expect(merged.tags).toEqual(["work"]);
    expect(repointParents(useStore.getState().data, "link", b.id, "link", a.id).notes[0]?.parent?.id).toBe(
      a.id,
    );
  });

  it("finds same-site and similar-name tool duplicates and supports dismissal", () => {
    const a = useStore.getState().addTool({ name: "Notion", url: "https://notion.so" });
    const b = useStore.getState().addTool({ name: "Notion", url: "https://www.notion.so/?utm_source=x" });
    const c = useStore.getState().addTool({ name: "Notion", url: "" });
    expect(findDuplicateTools([a, b, c], []).length).toBeGreaterThanOrEqual(2);
    expect(findDuplicateTools([a, b], [`tool:${pairKey(a.id, b.id)}`])).toEqual([]);
  });

  it("finds similar notes, excludes blank notes, and respects scoped dismissals", () => {
    const a = useStore.getState().addNote({ title: "Project planning", body: "Quarterly goals" });
    const b = useStore.getState().addNote({ title: "Project planning", body: "Quarterly goals" });
    useStore.getState().addNote({ title: "", body: "" });
    expect(findDuplicateNotes(useStore.getState().data.notes, [])).toHaveLength(1);
    expect(findDuplicateNotes([a, b], [`note:${pairKey(a.id, b.id)}`])).toEqual([]);
  });

  it("does not match distinct short tool names or short note titles by empty bigrams", () => {
    const toolA = useStore.getState().addTool({ name: "A", url: "" });
    const toolB = useStore.getState().addTool({ name: "B", url: "" });
    const noteA = useStore.getState().addNote({ title: "A", body: "first" });
    const noteB = useStore.getState().addNote({ title: "B", body: "second" });
    expect(findDuplicateTools([toolA, toolB], [])).toEqual([]);
    expect(findDuplicateNotes([noteA, noteB], [])).toEqual([]);
  });
});

describe("Tags and calendar helpers", () => {
  it("aggregates, renames and removes tags across collections through store actions", () => {
    const link = useStore.getState().addLink({ url: "https://example.com", tags: ["Work"] });
    const tool = useStore.getState().addTool({ name: "Work app", tags: ["work"] });
    useStore.getState().addNote({ title: "Planning", tags: ["Work"] });
    expect(collectTags(useStore.getState().data)[0]).toMatchObject({ name: "Work", total: 3 });
    expect(useStore.getState().renameTag("work", "Projects")).toBe(true);
    expect(useStore.getState().data.links.find((x) => x.id === link.id)?.tags).toEqual(["Projects"]);
    expect(useStore.getState().data.tools.find((x) => x.id === tool.id)?.tags).toEqual(["Projects"]);
    expect(useStore.getState().removeTag("projects")).toBe(true);
    expect(collectTags(useStore.getState().data)).toEqual([]);
  });

  it("calculates the configured week start", () => {
    expect(startOfWeek("2026-11-11", 1)).toBe("2026-11-09");
    expect(startOfWeek("2026-11-11", 0)).toBe("2026-11-08");
  });
});

describe("Reminders and bookmarks", () => {
  it("skips weekends for weekday reminders", () => {
    const base = new Date(2026, 9, 23, 9, 0);
    const next = nextFire(base.toISOString(), "weekdays", base.getTime());
    expect(next).toBe(new Date(2026, 9, 26, 9, 0).toISOString());
  });

  it("clamps monthly reminders to the last available day", () => {
    const base = new Date(2024, 0, 31, 9, 0);
    expect(nextFire(base.toISOString(), "monthly", base.getTime())).toBe(
      new Date(2024, 1, 29, 9, 0).toISOString(),
    );
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
  });

  it("does not reschedule one-off reminders", () => {
    expect(nextFire("2026-10-26T09:00:00Z", "none")).toBeNull();
  });

  it("imports browser bookmarks with decoded titles and dates", () => {
    const items = parseBookmarkFile(
      '<DL><DT><A HREF="https://example.com" ADD_DATE="1704067200">Tools &amp; plans</A></DL>',
    );
    expect(items).toEqual([
      {
        url: "https://example.com/",
        title: "Tools & plans",
        addDate: "2024-01-01T00:00:00.000Z",
        folder: [],
        tags: [],
      },
    ]);
  });

  it("round-trips Waymark bookmark exports (tags attribute, per-link dates, title suffix)", () => {
    const link = useStore.getState().addLink({
      url: "https://roundtrip.example.com/page",
      title: "Lesson 1",
      tags: ["esl", "grade-10"],
    });
    useStore.getState().updateLink(link.id, { createdAt: "2023-05-17T08:00:00.000Z" });
    const current = useStore.getState().data.links.find((l) => l.id === link.id)!;
    const html = exportBookmarksHtml([current]);
    const items = parseBookmarkFile(html);
    expect(items).toHaveLength(1);
    const b = items[0]!;
    expect(b.title).toBe("Lesson 1");
    expect(b.tags).toEqual(["esl", "grade-10"]);
    expect(b.addDate).toBe("2023-05-17T08:00:00.000Z");
    const asLinks = bookmarksToLinks(items);
    expect(asLinks[0]!.title).toBe("Lesson 1");
    expect(asLinks[0]!.tags).toEqual(["esl", "grade-10"]);
    expect(asLinks[0]!.createdAt).toBe("2023-05-17T08:00:00.000Z");
  });
});

describe("Numbered lesson material", () => {
  it("does not flag numbered units, lessons or quizzes as duplicates", () => {
    const l1 = useStore.getState().addLink({ url: "https://school.example.com/unit-1", title: "Unit 1" });
    const l2 = useStore.getState().addLink({ url: "https://school.example.com/unit-2", title: "Unit 2" });
    expect(findDuplicateLinks([l1, l2], [])).toEqual([]);

    const t1 = useStore.getState().addTool({ name: "Lesson 1", url: "" });
    const t2 = useStore.getState().addTool({ name: "Lesson 2", url: "" });
    expect(findDuplicateTools([t1, t2], [])).toEqual([]);

    const n1 = useStore.getState().addNote({ title: "Unit 1", body: "vocabulary" });
    const n2 = useStore.getState().addNote({ title: "Unit 2", body: "vocabulary" });
    expect(findDuplicateNotes([n1, n2], [])).toEqual([]);
  });

  it("still flags identical numbered items", () => {
    const n1 = useStore.getState().addNote({ title: "Unit 1", body: "vocabulary" });
    const n2 = useStore.getState().addNote({ title: "Unit 1", body: "vocabulary" });
    expect(findDuplicateNotes([n1, n2], [])).toHaveLength(1);

    const t1 = useStore.getState().addTool({ name: "Quiz 3", url: "" });
    const t2 = useStore.getState().addTool({ name: "Quiz 3", url: "" });
    expect(findDuplicateTools([t1, t2], [])).toHaveLength(1);
  });
});

describe("Crash-safe persistence", () => {
  it("blocks saving and reports an error when the saved workspace is corrupt", () => {
    (globalThis as any).localStorage.setItem("waymark-data-v1", "{}");
    useStore.setState({ hydrated: false });
    useStore.getState().hydrate();
    expect(useStore.getState().loadError).toBeTruthy();

    useStore.getState().addLink({ url: "https://example.com" });
    expect((globalThis as any).localStorage.getItem("waymark-data-v1")).toBe("{}");

    useStore.getState().dismissLoadError();
    expect(useStore.getState().loadError).toBeNull();
    // Starting fresh discards edits made while persistence was blocked;
    // they must not leak to disk on unblock.
    expect((globalThis as any).localStorage.getItem("waymark-data-v1")).not.toContain("example.com");
    expect(() => JSON.parse((globalThis as any).localStorage.getItem("waymark-data-v1"))).not.toThrow();
  });

  it("treats truncated JSON as corrupt instead of wiping it", () => {
    (globalThis as any).localStorage.setItem("waymark-data-v1", '{"links": [');
    useStore.setState({ hydrated: false });
    useStore.getState().hydrate();
    expect(useStore.getState().loadError).toBeTruthy();
    expect(useStore.getState().data.links).toEqual([]);
    useStore.getState().addNote({ title: "scratch" });
    expect((globalThis as any).localStorage.getItem("waymark-data-v1")).toBe('{"links": [');
  });

  it("restores the newest readable snapshot after a corrupt load", async () => {
    const saved = emptyWorkspace();
    saved.links = [
      {
        id: "link-1",
        url: "https://restored.example.com",
        title: "Restored",
        description: "",
        tags: [],
        status: "inbox",
        favorite: false,
        toolIds: [],
        visits: 0,
        lastVisitedAt: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        archivedAt: null,
      },
    ];
    const writeWorkspace = vi.fn(() => true);
    (window as any).waymark = {
      isElectron: true,
      readWorkspace: () => "{corrupt",
      writeWorkspace,
      listBackups: async () => [
        { name: "workspace-new.json", createdAt: "2026-01-02T00:00:00.000Z", size: 10 },
        { name: "workspace-old.json", createdAt: "2026-01-01T00:00:00.000Z", size: 10 },
      ],
      readBackup: async (name: string) =>
        name === "workspace-new.json" ? "{also corrupt" : serializeWorkspace(saved),
    };
    try {
      useStore.setState({ hydrated: false });
      useStore.getState().hydrate();
      expect(useStore.getState().loadError).toBeTruthy();

      const ok = await useStore.getState().restoreFromBackup();
      expect(ok).toBe(true);
      expect(useStore.getState().loadError).toBeNull();
      expect(useStore.getState().data.links[0]?.title).toBe("Restored");
      expect(writeWorkspace).toHaveBeenCalled();
    } finally {
      delete (window as any).waymark;
    }
  });
});

describe("Task field round-trip", () => {
  it("keeps tags, subtasks, dependencies and recurrence through save and reload", () => {
    const dep = useStore.getState().addTask({ title: "Prepare materials" });
    const sub = useStore.getState().addTask({ title: "Warm-up" });
    const task = useStore.getState().addTask({
      title: "Teach unit 1",
      tags: ["esl", "grade-10"],
      recurrence: "weekly",
      dependencies: [{ type: "task", id: dep.id }],
      subtasks: [sub],
    });
    expect(task.tags).toEqual(["esl", "grade-10"]);
    expect(task.recurrence).toBe("weekly");
    expect(task.dependencies).toEqual([{ type: "task", id: dep.id }]);
    expect(task.subtasks[0]?.parent).toEqual({ type: "task", id: task.id });

    useStore.setState({ hydrated: false });
    useStore.getState().hydrate();
    const reloaded = useStore.getState().data.tasks.find((t) => t.id === task.id);
    expect(reloaded?.tags).toEqual(["esl", "grade-10"]);
    expect(reloaded?.recurrence).toBe("weekly");
    expect(reloaded?.dependencies).toEqual([{ type: "task", id: dep.id }]);
    expect(reloaded?.subtasks[0]?.title).toBe("Warm-up");
  });
});

describe("Task updates", () => {
  it("assigns timeSpentMinutes like any other patched field instead of adding to it", () => {
    const task = useStore.getState().addTask({ title: "Write the report" });
    const timeOf = () =>
      useStore.getState().data.tasks.find((t) => t.id === task.id)?.timeSpentMinutes;

    useStore.getState().updateTask(task.id, { timeSpentMinutes: 10 });
    expect(timeOf()).toBe(10);
    // A second identical patch must not accumulate; focus sessions record time
    // through completeFocusSession, not by re-patching the total.
    useStore.getState().updateTask(task.id, { timeSpentMinutes: 10 });
    expect(timeOf()).toBe(10);
    useStore.getState().updateTask(task.id, { timeSpentMinutes: 0 });
    expect(timeOf()).toBe(0);
  });
});

describe("Export and import", () => {
  function blobText(b: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error);
      r.readAsText(b);
    });
  }

  it("round-trips the workspace through JSON export and import", async () => {
    const blobs: Blob[] = [];
    const createObjectURL = vi.fn((b: Blob) => {
      blobs.push(b);
      return "blob:mock";
    });
    const revokeObjectURL = vi.fn();
    (URL as any).createObjectURL = createObjectURL;
    (URL as any).revokeObjectURL = revokeObjectURL;
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const confirmSpy = vi.spyOn(globalThis, "confirm").mockReturnValue(true);
    try {
      useStore.getState().addLink({ url: "https://example.com", title: "A, \"quoted\" link", tags: ["x"] });
      useStore.getState().addTask({ title: "Grade essays", tags: ["esl"], priority: "high" });
      useStore.getState().addNote({ title: "Lesson plan", body: "Step 1" });
      const before = useStore.getState().data;

      useStore.getState().exportWorkspace("json");
      expect(blobs).toHaveLength(1);
      const text = await blobText(blobs[0]!);
      const parsed = parseBackup(text);
      expect(parsed.links).toHaveLength(1);
      expect(parsed.tasks).toHaveLength(1);
      expect(parsed.notes).toHaveLength(1);

      useStore.setState({ data: emptyWorkspace() });
      const file = new File([text], "backup.json", { type: "application/json" });
      // jsdom's File has no .text()
      (file as any).text = async () => text;
      const ok = await useStore.getState().importWorkspace(file);
      expect(ok).toBe(true);
      const after = useStore.getState().data;
      expect(after.links[0]?.title).toBe(before.links[0]?.title);
      expect(after.tasks[0]?.tags).toEqual(["esl"]);
      expect(after.notes[0]?.body).toBe("Step 1");
    } finally {
      clickSpy.mockRestore();
      confirmSpy.mockRestore();
    }
  });

  it("preserves unknown top-level collections so a newer workspace.json survives load+re-export", () => {
    const widgets = [{ id: "w1", label: "from a newer build" }];
    const text = JSON.stringify({ ...emptyWorkspace(), widgets });
    const parsed = parseBackup(text);
    expect((parsed as unknown as { widgets: unknown }).widgets).toEqual(widgets);
    const out = JSON.parse(serializeWorkspace(parsed));
    expect(out.data.widgets).toEqual(widgets);
  });

  it("normalizeWorkspace keeps unknown keys when replacing the whole workspace", () => {
    const base = { ...emptyWorkspace(), widgets: [{ id: "w1" }] };
    base.tasks = [{ id: "t1", title: "legacy", status: "todo" }] as never;
    useStore.getState().replaceAll(base as never);
    expect((useStore.getState().data as unknown as { widgets: unknown }).widgets).toEqual([{ id: "w1" }]);    const t = useStore.getState().data.tasks[0]!;
    expect(t.tags).toEqual([]);
    expect(t.subtasks).toEqual([]);
    expect(t.dependencies).toEqual([]);
  });

  it("labels CSV rows by type and quotes cells safely", async () => {
    const blobs: Blob[] = [];
    (URL as any).createObjectURL = vi.fn((b: Blob) => {
      blobs.push(b);
      return "blob:mock";
    });
    (URL as any).revokeObjectURL = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      useStore.getState().addLink({ url: "https://example.com", title: 'A, "quoted" link' });
      useStore.getState().addTask({ title: "Grade essays", tags: ["esl", "writing"] });
      useStore.getState().exportWorkspace("csv");
      const text = await blobText(blobs[0]!);
      expect(text).toContain('"link"');
      expect(text).toContain('"task"');
      expect(text).toContain('"A, ""quoted"" link"');
      expect(text).toContain('"esl; writing"');
    } finally {
      clickSpy.mockRestore();
    }
  });
});

describe("Merge helpers and tag rename", () => {
  it("unions tags and steps and keeps the higher rating when merging tools", () => {
    const a = useStore.getState().addTool({ name: "Notion", tags: ["work"], rating: 3 });
    const b = useStore.getState().addTool({ name: "Notion", tags: ["notes"], rating: 5 });
    useStore.getState().addStep(a.id, "Step A");
    useStore.getState().addStep(b.id, "Step B");
    const current = useStore.getState().data;
    const merged = mergeTools(
      current.tools.find((t) => t.id === a.id)!,
      current.tools.find((t) => t.id === b.id)!,
    );
    expect(merged.tags).toEqual(["work", "notes"]);
    expect(merged.rating).toBe(5);
    expect(merged.steps.map((s) => s.text)).toEqual(["Step A", "Step B"]);
  });

  it("does not create duplicate tags when renaming onto an existing tag", () => {
    const link = useStore.getState().addLink({ url: "https://example.com", tags: ["Work", "projects"] });
    expect(useStore.getState().renameTag("work", "Projects")).toBe(true);
    expect(useStore.getState().data.links.find((l) => l.id === link.id)?.tags).toEqual(["Projects"]);
  });
});

describe("Auto-backup reliability", () => {
  function BackupHarness() {
    useAutoBackup();
    return null;
  }

  afterEach(() => {
    delete (window as any).waymark;
    vi.useRealTimers();
  });

  it("retries a failed snapshot instead of marking it written", async () => {
    vi.useFakeTimers();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const writeBackup = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    (window as any).waymark = {
      isElectron: true,
      writeBackup,
      writeWorkspace: () => true,
      readWorkspace: () => null,
    };
    useStore.setState({ hydrated: true });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(BackupHarness));
      });
      expect(writeBackup).not.toHaveBeenCalled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(writeBackup).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(writeBackup).toHaveBeenCalledTimes(2);
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("forces a snapshot after 120s of continuous edits", async () => {
    vi.useFakeTimers();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const writeBackup = vi.fn().mockResolvedValue(true);
    (window as any).waymark = {
      isElectron: true,
      writeBackup,
      writeWorkspace: () => true,
      readWorkspace: () => null,
    };
    useStore.setState({ hydrated: true });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(BackupHarness));
      });
      for (let i = 0; i < 6; i++) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(20_000);
        });
        act(() => {
          useStore.setState((s) => ({
            data: { ...s.data, dismissedMatches: [...s.data.dismissedMatches, `edit-${i}`] },
          }));
        });
      }
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(writeBackup).toHaveBeenCalled();
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});
