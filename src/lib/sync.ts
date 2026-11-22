import { today } from "./dates";
import { serializeWorkspace } from "./backup";
import type { WorkspaceData } from "./types";

export interface SyncStatus {
  lastExportAt: string | null;
  lastImportAt: string | null;
  deviceId: string;
}

const SYNC_KEY = "waymark-sync-v1";

export function getDeviceId(): string {
  let id = localStorage.getItem("waymark-device-id");
  if (!id) {
    id = `dev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem("waymark-device-id", id);
  }
  return id;
}

export function loadSyncStatus(): SyncStatus {
  try {
    const raw = localStorage.getItem(SYNC_KEY);
    if (raw) return JSON.parse(raw) as SyncStatus;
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
  const json = serializeWorkspace(data);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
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
