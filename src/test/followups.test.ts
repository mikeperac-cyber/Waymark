import { beforeEach, describe, expect, it } from "vitest";
import { emptyWorkspace, useStore } from "@/lib/store";
import { getWorkspaceHealth } from "@/lib/health";
import { getLinkHealth } from "@/lib/link-health";
import { findRelatedItems } from "@/lib/relationships";
import { decryptBackup, encryptBackup, isEncryptedBackup } from "@/lib/crypto";
import { emptySearchQuery, runUnifiedSearch } from "@/lib/search";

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

describe("workspace health", () => {
  it("reports duplicates, overdue work, stale inbox links, and broken references", () => {
    useStore.getState().addLink({
      url: "https://example.com/page?utm_source=test",
      createdAt: "2020-01-01T00:00:00.000Z",
    });
    useStore.getState().addLink({ url: "https://www.example.com/page" });
    useStore.getState().addTask({
      title: "Overdue",
      dueDate: "2020-01-01",
      parent: { type: "link", id: "missing-link" },
    });

    const health = getWorkspaceHealth(useStore.getState().data, Date.parse("2026-01-01T00:00:00.000Z"));
    expect(health.counts.link).toBe(2);
    expect(health.overdueTasks).toBe(1);
    expect(health.staleInboxLinks).toBeGreaterThanOrEqual(1);
    expect(health.duplicateLinks).toBe(1);
    expect(health.orphanedParents).toBe(1);
  });
});

describe("link health", () => {
  it("distinguishes invalid, duplicate, and stale links", () => {
    const invalid = useStore.getState().addLink({ url: "not a url" });
    const first = useStore.getState().addLink({ url: "https://example.com/page" });
    const second = useStore.getState().addLink({ url: "https://www.example.com/page/" });
    const stale = useStore.getState().addLink({
      url: "https://stale.example.com",
      createdAt: "2020-01-01T00:00:00.000Z",
    });
    const links = useStore.getState().data.links;
    const now = Date.parse("2026-01-01T00:00:00.000Z");

    expect(getLinkHealth(links.find((l) => l.id === invalid.id)!, links, now).state).toBe("invalid");
    expect(getLinkHealth(links.find((l) => l.id === first.id)!, links, now).state).toBe("duplicate");
    expect(getLinkHealth(links.find((l) => l.id === second.id)!, links, now).state).toBe("duplicate");
    expect(getLinkHealth(links.find((l) => l.id === stale.id)!, links, now).state).toBe("stale");
  });
});

describe("related items", () => {
  it("finds items in other collections that share tags", () => {
    const note = useStore.getState().addNote({ title: "Plan", tags: ["work"] });
    useStore.getState().addLink({ url: "https://example.com", title: "Work resource", tags: ["Work"] });
    const related = findRelatedItems(useStore.getState().data, {
      type: "note",
      id: note.id,
      tags: note.tags,
    });
    expect(related).toHaveLength(1);
    expect(related[0]).toMatchObject({ type: "link", title: "Work resource", sharedTags: ["Work"] });
  });
});

describe("encrypted backups", () => {
  it("round-trips through AES-GCM without storing plaintext", async () => {
    const text = "{\"hello\":\"waymark\"}";
    const encrypted = await encryptBackup(text, "correct horse");
    expect(isEncryptedBackup(encrypted)).toBe(true);
    expect(encrypted).not.toContain("waymark");
    await expect(decryptBackup(encrypted, "wrong password")).rejects.toThrow();
    await expect(decryptBackup(encrypted, "correct horse")).resolves.toBe(text);
  });
});

describe("large-workspace search performance", () => {
  it("searches a few thousand links without a pathological slowdown", () => {
    const data = emptyWorkspace();
    data.links = Array.from({ length: 3000 }, (_, index) => ({
      id: `link-${index}`,
      url: `https://example.com/page-${index}`,
      title: index % 100 === 0 ? `Project ${index}` : `Reference ${index}`,
      description: "A saved page for the workspace",
      tags: index % 2 === 0 ? ["work"] : ["personal"],
      status: "inbox",
      favorite: false,
      toolIds: [],
      visits: 0,
      lastVisitedAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      archivedAt: null,
    }));

    const started = performance.now();
    const results = runUnifiedSearch(
      { ...emptySearchQuery(), q: "project", limit: 50 },
      data,
    );
    const elapsed = performance.now() - started;

    expect(results.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(2000);
  });
});
