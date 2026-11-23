import { describe, expect, it } from "vitest";
import { findDuplicateTools, pairKey } from "../lib/matching";
import type { Tool } from "../lib/types";

/**
 * Regression guard for the name-similarity scan in findDuplicateTools.
 *
 * That scan walks a recency-sorted copy of the tool list while the URL groups
 * walk the original order. It used to pair `scanList[i]` with `active[j]`, so
 * whenever the two orders differed it compared one tool's indexed name against
 * another tool's data — reporting self-pairs and pairs whose dismissal key did
 * not match what was shown.
 */

function tool(id: string, name: string, updatedAt: string): Tool {
  return {
    id,
    name,
    url: `https://tools.example.com/${id}`,
    description: "",
    category: "",
    tags: [],
    status: "active",
    steps: [],
    rating: 0,
    cost: "",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt,
    archivedAt: null,
  };
}

/** Oldest first, so the recency sort reverses this list. */
const tools = [
  tool("t0", "Notion", "2026-01-01T00:00:00.000Z"),
  tool("t1", "Notion", "2026-01-02T00:00:00.000Z"),
  tool("t2", "Notion", "2026-01-03T00:00:00.000Z"),
  tool("t3", "Notion", "2026-01-04T00:00:00.000Z"),
  tool("t4", "Notion", "2026-01-05T00:00:00.000Z"),
];

const ids = tools.map((t) => t.id);

/** Every genuine pair among the five identically named tools. */
const expectedKeys = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => `tool:${pairKey(a, b)}`));

function keysOf(pairs: ReturnType<typeof findDuplicateTools>): string[] {
  return pairs.map((p) => `tool:${pairKey(p.a.id, p.b.id)}`);
}

describe("findDuplicateTools name-similarity scan", () => {
  it("reports each genuine pair once, never a tool against itself", () => {
    // Guard the premise: the recency order really is the reverse of `tools`.
    expect(tools.map((t) => t.updatedAt)).toEqual([...tools.map((t) => t.updatedAt)].sort());

    const pairs = findDuplicateTools(tools, []);

    expect(pairs.every((p) => p.a.id !== p.b.id)).toBe(true);
    expect(new Set(keysOf(pairs))).toEqual(new Set(expectedKeys));
    expect(keysOf(pairs)).toHaveLength(expectedKeys.length);
  });

  it("suppresses every reported duplicate once its pair key is dismissed", () => {
    const pairs = findDuplicateTools(tools, []);
    expect(pairs.length).toBeGreaterThan(0);

    // Dismissing the real pair keys must clear the list: before the fix the
    // scan emitted pairs under other (self / mismatched) keys, which survived.
    expect(findDuplicateTools(tools, expectedKeys)).toEqual([]);
  });

  it("suppresses a single dismissed pair and keeps the rest", () => {
    const dismissed = `tool:${pairKey("t0", "t1")}`;

    const pairs = findDuplicateTools(tools, [dismissed]);
    const keys = keysOf(pairs);

    expect(keys).not.toContain(dismissed);
    expect(pairs.some((p) => p.a.id === p.b.id)).toBe(false);
    expect(keys).toHaveLength(expectedKeys.length - 1);
    expect(new Set(keys)).toEqual(new Set(expectedKeys.filter((k) => k !== dismissed)));
  });
});
