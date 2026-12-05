import { collectTags } from "@/lib/store";
import type { WorkspaceData } from "@/lib/types";

/**
 * One pass over the workspace that yields the open-item counts keyed by route.
 * Sidebar, the command palette and the section overview pages all read this so
 * the badges can never drift apart.
 */
export function workspaceCounts(data: WorkspaceData): Record<string, number> {
  let archived = 0;
  let links = 0;
  let tools = 0;
  let tasks = 0;
  let reminders = 0;
  let notes = 0;
  let docs = 0;

  for (const l of data.links) {
    if (l.archivedAt) archived++;
    else links++;
  }
  for (const t of data.tools) {
    if (t.archivedAt) archived++;
    else tools++;
  }
  for (const t of data.tasks) {
    if (t.archivedAt) archived++;
    else if (t.status !== "done") tasks++;
  }
  for (const r of data.reminders) {
    if (r.archivedAt) archived++;
    else if (!r.done) reminders++;
  }
  for (const n of data.notes) {
    if (n.archivedAt) archived++;
    else notes++;
  }
  for (const d of data.docs) {
    if (d.archivedAt) archived++;
    else docs++;
  }

  const tagCount = collectTags(data).length;

  return {
    "/links": links,
    "/tools": tools,
    "/tasks": tasks,
    "/board": tasks,
    "/eisenhower": tasks,
    "/dependencies": tasks,
    "/reminders": reminders,
    "/notes": notes,
    "/docs": docs,
    "/tags": tagCount,
    "/archive": archived,
  };
}