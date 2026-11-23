import { beforeEach, describe, expect, it } from "vitest";
import { emptyWorkspace, useStore } from "@/lib/store";
import {
  createSavedView,
  loadSavedViews,
  saveSavedViews,
  setSavedViewPinned,
  type SavedView,
} from "@/lib/saved-views";

beforeEach(() => {
  (globalThis as any).localStorage.clear();
  useStore.setState({
    data: emptyWorkspace(),
    undoStack: [],
    hydrated: false,
    loadError: null,
    captureOpen: false,
  });
  useStore.getState().dismissLoadError();
});

describe("updateReminders", () => {
  it("updates the whole selection in a single store commit", () => {
    const a = useStore.getState().addReminder({ title: "A", remindAt: "2026-01-01T09:00:00.000Z" });
    const b = useStore.getState().addReminder({ title: "B", remindAt: "2026-01-02T09:00:00.000Z" });
    const untouched = useStore.getState().addReminder({
      title: "C",
      remindAt: "2026-01-03T09:00:00.000Z",
    });
    const stackBefore = useStore.getState().undoStack.length;

    useStore.getState().updateReminders([a.id, b.id], { done: true });

    const state = useStore.getState();
    expect(state.undoStack.length).toBe(stackBefore + 1);
    expect(state.data.reminders.find((r) => r.id === a.id)?.done).toBe(true);
    expect(state.data.reminders.find((r) => r.id === b.id)?.done).toBe(true);
    expect(state.data.reminders.find((r) => r.id === untouched.id)?.done).toBe(false);
  });

  it("touches every selected reminder with the same patch and timestamp", () => {
    const a = useStore.getState().addReminder({ title: "A", remindAt: "2026-01-01T09:00:00.000Z" });
    const b = useStore.getState().addReminder({ title: "B", remindAt: "2026-01-02T09:00:00.000Z" });
    const before = useStore.getState().data.reminders.map((r) => r.updatedAt);

    useStore.getState().updateReminders([a.id, b.id], {
      remindAt: "2026-02-01T09:00:00.000Z",
      done: false,
    });

    const reminders = useStore.getState().data.reminders;
    const updated = reminders.filter((r) => r.id === a.id || r.id === b.id);
    expect(updated.every((r) => r.remindAt === "2026-02-01T09:00:00.000Z")).toBe(true);
    expect(new Set(updated.map((r) => r.updatedAt)).size).toBe(1);
    expect(updated[0]!.updatedAt >= before[0]!).toBe(true);
  });

  it("is a no-op for an empty selection", () => {
    useStore.getState().addReminder({ title: "A", remindAt: "2026-01-01T09:00:00.000Z" });
    const dataBefore = useStore.getState().data;
    const stackBefore = useStore.getState().undoStack.length;

    useStore.getState().updateReminders([], { done: true });

    expect(useStore.getState().data).toBe(dataBefore);
    expect(useStore.getState().undoStack.length).toBe(stackBefore);
  });
});

describe("saved view pinning", () => {
  const base: SavedView = {
    id: "sv-1",
    name: "Inbox",
    icon: "bookmark",
    scope: "links",
    q: "",
    tags: [],
    sort: "relevance",
    pinned: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    useCount: 0,
  };

  it("coerces pinned to false unless it is exactly true", () => {
    localStorage.setItem(
      "waymark-saved-views-v1",
      JSON.stringify([
        { ...base, id: "on", pinned: true },
        { ...base, id: "string", pinned: "true" },
        { ...base, id: "one", pinned: 1 },
        { ...base, id: "missing", pinned: undefined },
      ]),
    );

    const views = loadSavedViews();
    const pinnedById = new Map(views.map((v) => [v.id, v.pinned]));
    expect(pinnedById.get("on")).toBe(true);
    expect(pinnedById.get("string")).toBe(false);
    expect(pinnedById.get("one")).toBe(false);
    expect(pinnedById.get("missing")).toBe(false);
  });

  it("setSavedViewPinned pins and unpins, and persists the flag", () => {
    saveSavedViews([base, { ...base, id: "sv-2", name: "Stale" }]);

    const pinned = setSavedViewPinned("sv-1", true);
    expect(pinned.find((v) => v.id === "sv-1")?.pinned).toBe(true);
    expect(pinned.find((v) => v.id === "sv-2")?.pinned).toBe(false);
    expect(loadSavedViews().find((v) => v.id === "sv-1")?.pinned).toBe(true);

    const unpinned = setSavedViewPinned("sv-1", false);
    expect(unpinned.find((v) => v.id === "sv-1")?.pinned).toBe(false);
    expect(loadSavedViews().find((v) => v.id === "sv-1")?.pinned).toBe(false);
  });

  it("leaves unknown ids untouched", () => {
    saveSavedViews([{ ...base, pinned: true }]);
    const views = setSavedViewPinned("missing", false);
    expect(views).toHaveLength(1);
    expect(views[0]!.pinned).toBe(true);
  });

  it("creates pinned views when asked, and unpinned otherwise", () => {
    expect(createSavedView("Pinned", "tasks", "", [], "relevance", true).pinned).toBe(true);
    expect(createSavedView("Plain", "tasks", "", [], "relevance").pinned).toBe(false);
  });
});
