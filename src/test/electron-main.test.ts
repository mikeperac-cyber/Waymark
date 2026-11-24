import { describe, expect, it } from "vitest";
import {
  countWorkspaceItems,
  isDestructiveWipe,
  validateWorkspaceJson,
} from "../../electron/lib/payload.cjs";
import {
  backupFileName,
  isSnapshotName,
  preWipeFileName,
  selectBackupsToDelete,
} from "../../electron/lib/rotation.cjs";
import { extractProtocolUrl, extractUrlArg, parseDeepLink } from "../../electron/lib/argv.cjs";
import { resolveUserData } from "../../electron/lib/paths.cjs";
import { formatDiagnostics } from "../../electron/lib/diagnostics.cjs";

function payload(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: 2,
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
    dismissedMatches: [],
    onboarded: true,
    settings: {},
    ...overrides,
  });
}

const items = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `id-${i}`, updatedAt: "2026-01-01T00:00:00.000Z" }));

describe("payload validation", () => {
  it("accepts a well-formed workspace and a wrapped export", () => {
    expect(() => validateWorkspaceJson(payload())).not.toThrow();
    expect(() => validateWorkspaceJson(JSON.stringify({ app: "waymark", data: JSON.parse(payload()) }))).not.toThrow();
  });

  it("rejects non-JSON, empty strings and missing collections", () => {
    expect(() => validateWorkspaceJson("")).toThrow();
    expect(() => validateWorkspaceJson("{not json")).toThrow();
    expect(() => validateWorkspaceJson(JSON.stringify({ links: [] }))).toThrow();
    expect(() => validateWorkspaceJson(JSON.stringify({ ...JSON.parse(payload()), tasks: null }))).toThrow();
  });

  it("counts every persisted collection, not just the core five", () => {
    expect(countWorkspaceItems(payload())).toBe(0);
    expect(countWorkspaceItems(payload({ habits: items(3), focusSessions: items(2) }))).toBe(5);
    expect(countWorkspaceItems("{not json")).toBeNull();
  });
});

describe("destructive-wipe guard", () => {
  it("flags a write that empties a non-empty workspace", () => {
    expect(isDestructiveWipe(payload({ links: items(2) }), payload())).toBe(true);
  });

  it("allows writes that keep or add items", () => {
    expect(isDestructiveWipe(payload({ links: items(2) }), payload({ tasks: items(1) }))).toBe(false);
    expect(isDestructiveWipe(payload(), payload())).toBe(false);
  });

  it("never treats a missing or unreadable previous payload as a wipe", () => {
    expect(isDestructiveWipe(null, payload())).toBe(false);
    expect(isDestructiveWipe("{broken", payload())).toBe(false);
  });
});

describe("snapshot retention", () => {
  const DAY = 86_400_000;
  const now = Date.parse("2026-06-01T12:00:00.000Z");

  it("keeps the ten newest snapshots even within one hour", () => {
    const snapshots = Array.from({ length: 14 }, (_, i) => ({
      name: `workspace-2026-06-01T11-${String(i).padStart(2, "0")}-00-000Z.json`,
      mtime: now - i * 60_000,
    }));
    const stale = selectBackupsToDelete(snapshots, now);
    // Ten newest are kept, and the remaining four collapse to one per-day copy.
    expect(stale).toHaveLength(3);
    expect(stale.map((s) => s.name)).not.toContain(snapshots[0]!.name);
    expect(stale.map((s) => s.name)).not.toContain(snapshots[10]!.name);
  });

  it("keeps one snapshot per day for the retention window", () => {
    const snapshots = Array.from({ length: 40 }, (_, i) => ({
      name: `workspace-day-${i}.json`,
      mtime: now - i * DAY,
    }));
    const stale = selectBackupsToDelete(snapshots, now, { recentKeep: 0, dailyKeepDays: 30 });
    // Days 0..30 are at or inside the cutoff; day 31 onwards is pruned.
    expect(stale).toHaveLength(9);
    expect(stale.every((s) => s.mtime < now - 30 * DAY)).toBe(true);
  });

  it("protects pre-wipe quarantine snapshots inside the window", () => {
    const snapshots = [
      { name: "workspace-pre-wipe-2026-05-20T10-00-00-000Z.json", mtime: now - 12 * DAY },
      { name: "workspace-2026-06-01T11-00-00-000Z.json", mtime: now - 1000 },
    ];
    const stale = selectBackupsToDelete(snapshots, now, { recentKeep: 1, dailyKeepDays: 30 });
    expect(stale).toHaveLength(0);
  });

  it("generates unique names and ignores foreign files", () => {
    expect(backupFileName("stamp", () => false)).toBe("workspace-stamp.json");
    expect(backupFileName("stamp", (name) => name === "workspace-stamp.json")).toBe("workspace-stamp-2.json");
    expect(preWipeFileName("stamp", () => false)).toBe("workspace-pre-wipe-stamp.json");
    expect(isSnapshotName("workspace-x.json")).toBe(true);
    expect(isSnapshotName("notes.txt")).toBe(false);
  });
});

describe("argv and deep links", () => {
  it("finds a web URL past switches and the executable", () => {
    expect(extractUrlArg(["Waymark.exe", "https://example.com/a"])).toBe("https://example.com/a");
    expect(extractUrlArg(["Waymark.exe", "--remote-debugging-port=1", "http://example.com"])).toBe(
      "http://example.com",
    );
    expect(extractUrlArg(["Waymark.exe", "not-a-url"])).toBeNull();
  });

  it("prefers a waymark: deep link and parses it", () => {
    const argv = ["Waymark.exe", "waymark:add?url=https%3A%2F%2Fexample.com%2Fpost"];
    expect(extractProtocolUrl(argv)).toBe("waymark:add?url=https%3A%2F%2Fexample.com%2Fpost");
    expect(parseDeepLink("waymark:add?url=https%3A%2F%2Fexample.com%2Fpost")).toEqual({
      action: "add",
      url: "https://example.com/post",
    });
    expect(parseDeepLink("waymark://add?url=https%3A%2F%2Fexample.com")).toEqual({
      action: "add",
      url: "https://example.com",
    });
  });

  it("ignores unknown actions and non-http targets", () => {
    expect(parseDeepLink("waymark:delete?id=1")).toBeNull();
    expect(parseDeepLink("waymark:add?url=javascript%3Aalert(1)")).toBeNull();
    expect(parseDeepLink("https://example.com")).toBeNull();
  });
});

describe("data location", () => {
  it("honours an explicit profile override first", () => {
    const location = resolveUserData("C:\\Users\\me\\AppData\\Roaming\\Waymark", {
      WAYMARK_USER_DATA: "C:\\tmp\\wm",
      PORTABLE_EXECUTABLE_DIR: "D:\\portable",
    });
    expect(location).toEqual({ dir: "C:\\tmp\\wm", portable: false, overridden: true });
  });

  it("gives a portable build its own folder beside the executable", () => {
    const location = resolveUserData("C:\\Users\\me\\AppData\\Roaming\\Waymark", {
      PORTABLE_EXECUTABLE_DIR: "D:\\portable",
    });
    expect(location.portable).toBe(true);
    expect(location.dir).toBe("D:\\portable\\Waymark Data");
  });

  it("falls back to the default profile for an installed build", () => {
    expect(resolveUserData("C:\\Waymark", {})).toEqual({
      dir: "C:\\Waymark",
      portable: false,
      overridden: false,
    });
  });
});

describe("diagnostics report", () => {
  it("reports versions, paths and counts without item content", () => {
    const report = formatDiagnostics({
      appVersion: "1.0.0",
      electron: "45.0.0",
      chrome: "142.0.0",
      node: "22.0.0",
      platform: "win32 x64",
      portable: true,
      overridden: false,
      userDataDir: "D:\\portable\\Waymark Data",
      dataFile: "D:\\portable\\Waymark Data\\workspace.json",
      dataSize: 2048,
      dataModifiedAt: "2026-06-01T10:00:00.000Z",
      itemCount: 42,
      snapshots: 3,
      snapshotBytes: 4096,
      newestSnapshotAt: "2026-06-01T11:00:00.000Z",
      lastWriteAt: null,
    });
    expect(report).toContain("1.0.0");
    expect(report).toContain("42 items");
    expect(report).toContain("portable");
    expect(report).toContain("No workspace content is included");
  });
});
