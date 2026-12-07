import { describe, expect, it } from "vitest";
import { emptyWorkspace } from "../lib/store";
import { peekLane } from "../lib/peek";

describe("peekLane", () => {
  it("lists live items of the same collection newest first", () => {
    const data = emptyWorkspace();
    const mkLink = (id: string, title: string, updatedAt: string, archivedAt: string | null) => ({
      id,
      url: `https://example.com/${id}`,
      title,
      description: "",
      tags: [],
      status: "inbox" as const,
      favorite: false,
      toolIds: [],
      visits: 0,
      lastVisitedAt: null,
      createdAt: updatedAt,
      updatedAt,
      archivedAt,
    });
    data.links = [
      mkLink("a", "First", "2026-01-01T00:00:00.000Z", null),
      mkLink("b", "Second", "2026-03-01T00:00:00.000Z", null),
      mkLink("c", "Gone", "2026-05-01T00:00:00.000Z", "2026-05-02T00:00:00.000Z"),
    ];

    const lane = peekLane(data, "link", "a");
    expect(lane.entries.map((e) => e.id)).toEqual(["b", "a"]);
    expect(lane.index).toBe(1);
  });

  it("reports an unknown item as absent from the lane", () => {
    const data = emptyWorkspace();
    expect(peekLane(data, "note", "missing")).toEqual({ entries: [], index: -1 });
  });
});
