import { describe, expect, it } from "vitest";
import { DASHBOARD_WIDGETS, normalizeDashboardLayout } from "@/lib/dashboard-widgets";

const defaultIds = DASHBOARD_WIDGETS.map((w) => w.id);

describe("dashboard layout normalization", () => {
  it("preserves saved order and visibility", () => {
    const layout = normalizeDashboardLayout([
      { id: "habits", visible: true },
      { id: "today", visible: false },
      { id: "pipeline", visible: true },
    ]);

    expect(layout.slice(0, 3)).toEqual([
      { id: "habits", visible: true },
      { id: "today", visible: false },
      { id: "pipeline", visible: true },
    ]);
  });

  it("drops duplicate and unknown ids, keeping the first saved entry", () => {
    const layout = normalizeDashboardLayout([
      { id: "today", visible: true },
      { id: "today", visible: false },
      { id: "not-a-widget", visible: true },
      { id: "week", visible: true },
    ]);

    // Duplicate collapsed to its first entry, unknown dropped, order kept.
    expect(layout.slice(0, 2)).toEqual([
      { id: "today", visible: true },
      { id: "week", visible: true },
    ]);
    expect(layout.map((w) => w.id).filter((id) => id === "today")).toHaveLength(1);
  });

  it("appends widgets added after the layout was saved", () => {
    const layout = normalizeDashboardLayout([{ id: "week", visible: true }]);

    expect(layout.map((w) => w.id)).toEqual([
      "week",
      ...defaultIds.filter((id) => id !== "week"),
    ]);
    expect(layout.every((w) => w.visible)).toBe(true);
  });

  it("returns the default order when no layout was saved", () => {
    const layout = normalizeDashboardLayout(undefined);

    expect(layout.map((w) => w.id)).toEqual(defaultIds);
    expect(layout.every((w) => w.visible)).toBe(true);
  });
});
