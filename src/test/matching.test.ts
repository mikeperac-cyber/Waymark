import { describe, it, expect } from "vitest";
import { bigrams, diceFromSets, jaccardFromSets, tokens, normalizeText, numericSignature } from "../lib/similarity";
import { findDuplicateLinks, pairKey } from "../lib/matching";
import type { LinkItem } from "../lib/types";

/* ─── similarity helpers ─── */

describe("bigrams", () => {
  it("returns empty set for short strings", () => {
    expect(bigrams("a").size).toBe(0);
    expect(bigrams("").size).toBe(0);
  });
  it("produces correct bigrams", () => {
    const b = bigrams("abc");
    expect(b.has("ab")).toBe(true);
    expect(b.has("bc")).toBe(true);
    expect(b.size).toBe(2);
  });
  it("is case-insensitive", () => {
    const b1 = bigrams("Hello");
    const b2 = bigrams("hello");
    expect(diceFromSets(b1, b2)).toBe(1);
  });
});

describe("diceFromSets", () => {
  it("returns 1 for identical sets", () => {
    const s = new Set(["ab", "bc"]);
    expect(diceFromSets(s, s)).toBe(1);
  });
  it("returns 0 for disjoint sets", () => {
    expect(diceFromSets(new Set(["ab"]), new Set(["cd"]))).toBe(0);
  });
  it("returns 0 when either set is empty", () => {
    expect(diceFromSets(new Set(), new Set(["ab"]))).toBe(0);
  });
  it("computes partial overlap correctly", () => {
    const a = new Set(["ab", "bc", "cd"]);
    const b = new Set(["ab", "bc", "de"]);
    const score = diceFromSets(a, b);
    expect(score).toBeCloseTo(0.667, 2);
  });
});

describe("jaccardFromSets", () => {
  it("returns 1 for identical sets", () => {
    const s = new Set(["x", "y"]);
    expect(jaccardFromSets(s, s)).toBe(1);
  });
  it("returns 0 for disjoint sets", () => {
    expect(jaccardFromSets(new Set(["a"]), new Set(["b"]))).toBe(0);
  });
  it("returns 0 when both empty", () => {
    expect(jaccardFromSets(new Set(), new Set())).toBe(0);
  });
});

describe("tokens", () => {
  it("splits and lowercases", () => {
    const t = tokens("Hello World");
    expect(t).toContain("hello");
    expect(t).toContain("world");
  });
});

describe("numericSignature", () => {
  it("extracts digit groups joined by comma", () => {
    expect(numericSignature("Unit 1")).toBe("1");
    expect(numericSignature("Chapter 2A3")).toBe("2,3");
    expect(numericSignature("v1.2.3")).toBe("1,2,3");
  });
  it("returns empty for no digits", () => {
    expect(numericSignature("hello")).toBe("");
  });
});

describe("normalizeText", () => {
  it("lowercases and trims", () => {
    expect(normalizeText("  Hello World  ")).toBe("hello world");
  });
});

/* ─── pairKey ─── */

describe("pairKey", () => {
  it("is order-independent", () => {
    expect(pairKey("a", "b")).toBe(pairKey("b", "a"));
  });
});

/* ─── findDuplicateLinks ─── */

function mkLink(overrides: Partial<LinkItem> & { id: string; url: string; title: string }): LinkItem {
  const t = new Date().toISOString();
  return {
    description: "", tags: [], status: "inbox", favorite: false,
    toolIds: [], visits: 0, lastVisitedAt: null,
    createdAt: t, updatedAt: t, archivedAt: null, ...overrides,
  };
}

describe("findDuplicateLinks", () => {
  it("returns empty for <2 links", () => {
    expect(findDuplicateLinks([mkLink({ id: "1", url: "https://a.com", title: "A" })], [])).toHaveLength(0);
  });
  it("finds exact duplicates", () => {
    const dupes = findDuplicateLinks([
      mkLink({ id: "1", url: "https://example.com/page", title: "Page" }),
      mkLink({ id: "2", url: "https://example.com/page", title: "Page" }),
    ], []);
    expect(dupes.length).toBeGreaterThanOrEqual(1);
    expect(dupes[0]!.kind).toBe("exact");
  });
  it("skips dismissed pairs", () => {
    const dupes = findDuplicateLinks([
      mkLink({ id: "1", url: "https://example.com/page", title: "Page" }),
      mkLink({ id: "2", url: "https://example.com/page", title: "Page" }),
    ], [pairKey("1", "2")]);
    expect(dupes).toHaveLength(0);
  });
  it("ignores archived links", () => {
    const dupes = findDuplicateLinks([
      mkLink({ id: "1", url: "https://example.com/p", title: "P", archivedAt: new Date().toISOString() }),
      mkLink({ id: "2", url: "https://example.com/p", title: "P" }),
    ], []);
    expect(dupes).toHaveLength(0);
  });
  it("does not pair 'Unit 1' with 'Unit 2' as similar", () => {
    const similar = findDuplicateLinks([
      mkLink({ id: "1", url: "https://example.com/u1", title: "Unit 1" }),
      mkLink({ id: "2", url: "https://example.com/u2", title: "Unit 2" }),
    ], []).filter((d) => d.kind === "similar");
    expect(similar).toHaveLength(0);
  });
});
