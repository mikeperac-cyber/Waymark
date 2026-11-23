import { describe, it, expect, vi, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { normalizeReadResult, normalizeWriteResult } from "@/lib/platform";
import { parseBackup, serializeWorkspace } from "@/lib/backup";
import { tasksToICS } from "@/lib/ical";
import { loadSyncStatus, getDeviceId } from "@/lib/sync";
import { loadSavedViews } from "@/lib/saved-views";
import { useStore, emptyWorkspace } from "@/lib/store";
import { useAutoBackup } from "@/hooks/use-auto-backup";
import type { Task } from "@/lib/types";

afterEach(() => {
  delete (window as any).waymark;
  vi.useRealTimers();
});

describe("workspace IPC result contract", () => {
  it("normalizes read results (legacy string, new object, failure)", () => {
    expect(normalizeReadResult("json")).toEqual({ ok: true, value: "json" });
    expect(normalizeReadResult(null)).toEqual({ ok: true, value: null });
    expect(normalizeReadResult({ ok: true, value: "json" })).toEqual({ ok: true, value: "json" });
    expect(normalizeReadResult({ ok: false, reason: "io-error" })).toEqual({ ok: false, reason: "io-error" });
    expect(normalizeReadResult(42)).toEqual({ ok: true, value: null });
  });

  it("normalizes write results (legacy boolean, new object)", () => {
    expect(normalizeWriteResult(true)).toEqual({ ok: true });
    expect(normalizeWriteResult(false)).toEqual({ ok: false });
    expect(normalizeWriteResult({ ok: false, reason: "invalid-payload" })).toEqual({
      ok: false,
      reason: "invalid-payload",
    });
    expect(normalizeWriteResult(undefined).ok).toBe(false);
  });

  it("blocks persistence when the desktop reports a read failure (file may hold data)", () => {
    const writeWorkspace = vi.fn(() => true);
    (window as any).waymark = {
      isElectron: true,
      readWorkspace: () => ({ ok: false, reason: "io-error" }),
      writeWorkspace,
    };
    useStore.setState({ hydrated: false, data: emptyWorkspace(), loadError: null });
    useStore.getState().hydrate();
    expect(useStore.getState().loadError).toMatch(/could not read/i);
    useStore.getState().addLink({ url: "https://example.com", title: "post-block write" });
    expect(writeWorkspace).not.toHaveBeenCalled();
    writeWorkspace.mockClear();
    useStore.getState().dismissLoadError();
    useStore.getState().addLink({ url: "https://example.com", title: "after dismiss" });
    expect(writeWorkspace).toHaveBeenCalled();
    const lastWrite = String((writeWorkspace.mock.calls as unknown[][])?.at(-1)?.[0]);
    expect(lastWrite).toContain("after dismiss");
    expect(lastWrite).not.toContain("post-block write");
  });

  it("treats a genuine ENOENT (ok:true, value:null) as first run without blocking", () => {
    const writeWorkspace = vi.fn(() => true);
    (window as any).waymark = {
      isElectron: true,
      readWorkspace: () => ({ ok: true, value: null }),
      writeWorkspace,
    };
    useStore.setState({ hydrated: false, data: emptyWorkspace(), loadError: null });
    useStore.getState().hydrate();
    expect(useStore.getState().loadError).toBeNull();
    useStore.getState().addLink({ url: "https://example.com", title: "fresh" });
    expect(writeWorkspace).toHaveBeenCalledTimes(1);
  });

  it("stops the 5s retry loop when the main process rejects an invalid payload", async () => {
    vi.useFakeTimers();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const writeWorkspaceAsync = vi.fn().mockResolvedValue({ ok: false, reason: "invalid-payload" });
    (window as any).waymark = {
      isElectron: true,
      readWorkspace: () => null,
      writeWorkspace: () => true,
      writeWorkspaceAsync,
    };
    useStore.setState({ hydrated: true });

    function Harness() {
      useAutoBackup();
      return null;
    }
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(Harness));
      });
      act(() => {
        useStore.getState().addLink({ url: "https://example.com", title: "rejected payload" });
      });
      // debounce flush fires the rejected write
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(writeWorkspaceAsync).toHaveBeenCalledTimes(1);
      // a disk error would schedule a 5s retry; an invalid-payload rejection must not
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(writeWorkspaceAsync).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});

function task(over: Partial<Task>): Task {
  return {
    id: "t1",
    title: "Task",
    details: "",
    status: "todo",
    priority: "medium",
    dueDate: "2026-11-22",
    parent: null,
    completedAt: null,
    subtasks: [],
    dependencies: [],
    recurrence: "none",
    tags: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    archivedAt: null,
    ...over,
  };
}

describe("ICS RFC 5545 conformance", () => {
  it("emits valid all-day VEVENTs with legal STATUS values", () => {
    const ics = tasksToICS([task({ status: "doing" })]);
    expect(ics).toContain("DTSTART;VALUE=DATE:20261122");
    expect(ics).toContain("DTEND;VALUE=DATE:20261123");
    expect(ics).toContain("STATUS:CONFIRMED");
    expect(ics).toContain("X-WAYMARK-STATUS:IN-PROGRESS");
    // VEVENT STATUS must never carry VTODO-only values
    expect(ics).not.toMatch(/^STATUS:(NEEDS-ACTION|IN-PROGRESS|COMPLETED)\r$/m);
  });

  it("escapes CRLF and normalizes it before escaping", () => {
    const ics = tasksToICS([task({ title: "line one\r\nDESCRIPTION:INJECTED" })]);
    const physicalLines = ics.split("\r\n");
    expect(physicalLines.some((l) => l.startsWith("DESCRIPTION:INJECTED"))).toBe(false);
    expect(ics).toContain("\\n");
  });

  it("folds long lines within 75 octets and never splits surrogate pairs", () => {
    const title = "🎓".repeat(60); // 4-byte emoji -> surrogate pairs
    const ics = tasksToICS([task({ title })]);
    const encoder = new TextEncoder();
    const lines = ics.split("\r\n");
    for (const line of lines) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }
    // Unfolding (RFC 5545 §3.1) must restore the exact title, surrogates intact.
    const unfolded: string[] = [];
    for (const line of lines) {
      if (line.startsWith(" ") && unfolded.length) unfolded[unfolded.length - 1] += line.slice(1);
      else unfolded.push(line);
    }
    const summary = unfolded.find((l) => l.startsWith("SUMMARY:"));
    expect(summary).toBe(`SUMMARY:${title}`);
  });

  it("includes dated subtasks", () => {
    const ics = tasksToICS([task({ dueDate: null, subtasks: [task({ id: "s1", title: "Sub", dueDate: "2026-12-01" })] })]);
    expect(ics).toContain("DTSTART;VALUE=DATE:20261201");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  });
});

describe("backup format contract", () => {
  it("refuses a file from a newer version instead of coercing it to v1", () => {
    const text = JSON.stringify({ ...emptyWorkspace(), version: 3 });
    expect(() => parseBackup(text)).toThrow(/newer version/i);
  });

  it("rejects collections with malformed elements rather than importing junk", () => {
    const base = emptyWorkspace();
    const bad = JSON.stringify({ ...base, links: [{ id: "l1", url: "https://ok.example" }, null] });
    expect(() => parseBackup(bad)).toThrow(/does not look like/i);
  });

  it("still accepts valid files and preserves unknown collections", () => {
    const base = { ...emptyWorkspace(), links: [{ id: "l1", url: "https://ok.example", title: "ok" }], widgets: [1, 2] };
    const parsed = parseBackup(JSON.stringify(base));
    expect(parsed.links).toHaveLength(1);
    expect((parsed as unknown as { widgets: unknown }).widgets).toEqual([1, 2]);
    expect(JSON.parse(serializeWorkspace(parsed)).data.widgets).toEqual([1, 2]);
  });
});

describe("localStorage contract guards", () => {
  it("loadSyncStatus returns a complete, valid status for any stored junk", () => {
    localStorage.setItem("waymark-sync-v1", "null");
    expect(loadSyncStatus().deviceId).toMatch(/^dev-/);
    localStorage.setItem("waymark-sync-v1", "{}");
    const s = loadSyncStatus();
    expect(s.deviceId).toMatch(/^dev-/);
    expect(s.lastExportAt).toBeNull();
    localStorage.setItem("waymark-sync-v1", JSON.stringify({ deviceId: "not-valid", lastExportAt: 5 }));
    const s2 = loadSyncStatus();
    expect(s2.deviceId).toMatch(/^dev-/);
    expect(s2.deviceId).not.toBe("not-valid");
    expect(s2.lastExportAt).toBeNull();
  });

  it("adopts a valid legacy device id once under the versioned key", () => {
    localStorage.removeItem("waymark-device-id-v1");
    localStorage.setItem("waymark-device-id", "dev-legacy-1");
    expect(getDeviceId()).toBe("dev-legacy-1");
    expect(localStorage.getItem("waymark-device-id-v1")).toBe("dev-legacy-1");
    localStorage.setItem("waymark-device-id-v1", "garbage");
    expect(getDeviceId()).toMatch(/^dev-/);
    expect(getDeviceId()).not.toBe("garbage");
  });

  it("loadSavedViews coerces junk entries instead of passing them through", () => {
    localStorage.setItem(
      "waymark-saved-views-v1",
      JSON.stringify([{ id: "v1" }, { id: 5 }, "junk", { id: "v2", useCount: "x", tags: "nope", sort: "bogus", scope: "weird" }]),
    );
    const views = loadSavedViews();
    expect(views.map((v) => v.id)).toEqual(["v1", "v2"]);
    const v2 = views[1]!;
    expect(v2.useCount).toBe(0);
    expect(v2.tags).toEqual([]);
    expect(v2.sort).toBe("relevance");
    expect(v2.scope).toBe("all");
  });
});
