import type { ItemType, ParentRef, WorkspaceData } from "./types";
import { COLLECTION } from "./types";
import { localDate } from "./dates";
import { normalizeUrl } from "./url";

export interface WorkspaceHealth {
  counts: Record<ItemType, number>;
  archived: number;
  overdueTasks: number;
  staleInboxLinks: number;
  duplicateLinks: number;
  orphanedParents: number;
  untagged: number;
}

const STALE_DAYS = 30;
const DAY_MS = 86_400_000;

function activeItems<T extends { archivedAt: string | null }>(items: T[]): T[] {
  return items.filter((item) => !item.archivedAt);
}

/** Cheap, read-only checks that answer “is this workspace healthy enough to trust?”. */
export function getWorkspaceHealth(data: WorkspaceData, now = Date.now()): WorkspaceHealth {
  const links = activeItems(data.links);
  const tools = activeItems(data.tools);
  const tasks = activeItems(data.tasks);
  const notes = activeItems(data.notes);
  const reminders = activeItems(data.reminders);
  const docs = activeItems(data.docs);

  const counts: Record<ItemType, number> = {
    link: links.length,
    tool: tools.length,
    task: tasks.length,
    note: notes.length,
    reminder: reminders.length,
    doc: docs.length,
  };

  const archived =
    data.links.length -
    links.length +
    (data.tools.length - tools.length) +
    (data.tasks.length - tasks.length) +
    (data.notes.length - notes.length) +
    (data.reminders.length - reminders.length) +
    (data.docs.length - docs.length);

  const today = localDate(new Date(now));
  const overdueTasks = tasks.filter(
    (task) => task.status !== "done" && task.dueDate !== null && task.dueDate < today,
  ).length;

  const staleInboxLinks = links.filter((link) => {
    if (link.status !== "inbox") return false;
    const created = Date.parse(link.createdAt);
    return Number.isFinite(created) && now - created > STALE_DAYS * DAY_MS;
  }).length;

  const urlCounts = new Map<string, number>();
  for (const link of links) {
    const key = normalizeUrl(link.url);
    urlCounts.set(key, (urlCounts.get(key) ?? 0) + 1);
  }
  const duplicateLinks = [...urlCounts.values()].reduce(
    (sum, count) => sum + Math.max(0, count - 1),
    0,
  );

  const exists = (ref: ParentRef): boolean =>
    (data[COLLECTION[ref.type]] as { id: string }[]).some((item) => item.id === ref.id);

  let orphanedParents = 0;
  const checkParent = (parent: ParentRef | null) => {
    if (parent && !exists(parent)) orphanedParents += 1;
  };
  for (const task of data.tasks) {
    checkParent(task.parent);
    for (const dependency of task.dependencies) {
      if (!exists(dependency)) orphanedParents += 1;
    }
  }
  for (const note of data.notes) checkParent(note.parent);
  for (const reminder of data.reminders) checkParent(reminder.parent);
  for (const doc of data.docs) checkParent(doc.parent);

  const untagged = [...links, ...tools, ...tasks, ...notes, ...docs].filter(
    (item) => item.tags.length === 0,
  ).length;

  return {
    counts,
    archived,
    overdueTasks,
    staleInboxLinks,
    duplicateLinks,
    orphanedParents,
    untagged,
  };
}
