import { beforeEach, describe, expect, it } from "vitest";
import { emptyWorkspace, useStore } from "@/lib/store";
import { runAutomationRules } from "@/lib/automation";
import { recordVersion, versionsForItem } from "@/lib/version-history";
import { hashPassword, verifyPassword } from "@/lib/app-lock";

beforeEach(() => {
  (globalThis as any).localStorage.clear();
  useStore.setState({ data: emptyWorkspace(), undoStack: [], hydrated: false, loadError: null, captureOpen: false });
  useStore.getState().dismissLoadError();
});

describe("automation rules", () => {
  it("archives stale inbox links", () => {
    useStore.getState().updateSettings({
      automationRules: [{ id: "r1", name: "Archive stale", enabled: true, condition: "stale_inbox_links", action: "archive", thresholdDays: 1 }],
    });
    const link = useStore.getState().addLink({ url: "https://example.com", createdAt: "2020-01-01T00:00:00.000Z" });
    useStore.getState().updateLink(link.id, { status: "inbox" });
    const result = runAutomationRules(useStore.getState().data, new Date("2026-01-01T00:00:00.000Z"));
    expect(result.applied[0]?.count).toBe(1);
    expect(result.data.links[0]?.archivedAt).toBeTruthy();
  });
});

describe("version history", () => {
  it("records and lists versions", () => {
    const link = useStore.getState().addLink({ url: "https://example.com", title: "Example" });
    const data = recordVersion(useStore.getState().data, "link", link.id, link.title, link);
    expect(versionsForItem(data, "link", link.id)).toHaveLength(1);
  });
});

describe("app lock", () => {
  it("hashes and verifies passwords", async () => {
    const hash = await hashPassword("secret");
    expect(await verifyPassword("secret", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });
});