import { today } from "./dates";
import { downloadTextFile, serializeWorkspace } from "./backup";
import type { WorkspaceData } from "./types";

export interface SyncStatus {
  lastExportAt: string | null;
  lastImportAt: string | null;
  deviceId: string;
}

const SYNC_KEY = "waymark-sync-v1";

const DEVICE_KEY = "waymark-device-id-v1";
const LEGACY_DEVICE_KEY = "waymark-device-id";
const DEVICE_ID_RE = /^dev-[\w-]+$/;

export function getDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id || !DEVICE_ID_RE.test(id)) {
      // Adopt a valid legacy id once, otherwise generate a fresh one.
      const legacy = localStorage.getItem(LEGACY_DEVICE_KEY);
      id = legacy && DEVICE_ID_RE.test(legacy) ? legacy : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return `dev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

export function loadSyncStatus(): SyncStatus {
  try {
    const raw = localStorage.getItem(SYNC_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const p = parsed as Partial<SyncStatus>;
        return {
          lastExportAt: typeof p.lastExportAt === "string" ? p.lastExportAt : null,
          lastImportAt: typeof p.lastImportAt === "string" ? p.lastImportAt : null,
          deviceId: typeof p.deviceId === "string" && DEVICE_ID_RE.test(p.deviceId) ? p.deviceId : getDeviceId(),
        };
      }
    }
  } catch { /* ignore */ }
  return { lastExportAt: null, lastImportAt: null, deviceId: getDeviceId() };
}

export function saveSyncStatus(s: SyncStatus): void {
  try { localStorage.setItem(SYNC_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

/** Export a shareable snapshot file and mark it in sync status. */
export function exportSnapshot(data: WorkspaceData): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `waymark-snapshot-${today()}-${stamp}.json`;
  downloadTextFile(filename, serializeWorkspace(data));
  const s = loadSyncStatus();
  s.lastExportAt = new Date().toISOString();
  saveSyncStatus(s);
  return filename;
}

/**
 * Generate a Markdown summary snapshot suitable for sharing via email/chat.
 */
export function generateSnapshotMarkdown(data: WorkspaceData): string {
  const date = new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
  const lines: string[] = [
    `# Waymark Workspace Snapshot — ${date}`,
    "",
    `**Device:** ${loadSyncStatus().deviceId}`,
    "",
    "## Summary",
    "",
    `| Collection | Count |`,
    `|---|---|`,
    `| Links | ${data.links.filter((l) => !l.archivedAt).length} |`,
    `| Tools | ${data.tools.filter((t) => !t.archivedAt).length} |`,
    `| Tasks | ${data.tasks.filter((t) => !t.archivedAt && t.status !== "done").length} |`,
    `| Notes | ${data.notes.filter((n) => !n.archivedAt).length} |`,
    `| Reminders | ${data.reminders.filter((r) => !r.archivedAt && !r.done).length} |`,
    `| Documents | ${data.docs.filter((d) => !d.archivedAt).length} |`,
    "",
  ];

  const activeTasks = data.tasks.filter((t) => !t.archivedAt && t.status !== "done").slice(0, 20);
  if (activeTasks.length) {
    lines.push("## Active Tasks", "");
    for (const t of activeTasks) {
      const due = t.dueDate ? ` (due ${t.dueDate})` : "";
      lines.push(`- [ ] **${t.title}** — ${t.priority}${due}`);
    }
    lines.push("");
  }

  const upcoming = data.reminders.filter((r) => !r.archivedAt && !r.done).slice(0, 10);
  if (upcoming.length) {
    lines.push("## Upcoming Reminders", "");
    for (const r of upcoming) {
      lines.push(`- 🔔 **${r.title}** — ${new Date(r.remindAt).toLocaleDateString()}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}
