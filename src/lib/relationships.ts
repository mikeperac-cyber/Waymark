import type { ItemType, WorkspaceData } from "./types";

export interface RelatedItem {
  type: ItemType;
  id: string;
  title: string;
  tags: string[];
  sharedTags: string[];
}

/** Find active items in other collections that share tags with the target. */
export function findRelatedItems(
  data: WorkspaceData,
  target: { type: ItemType; id: string; tags: string[] },
  limit = 4,
): RelatedItem[] {
  const tags = new Set(target.tags.map((tag) => tag.toLowerCase()).filter(Boolean));
  if (!tags.size) return [];

  const candidates: RelatedItem[] = [];
  const add = (type: ItemType, id: string, title: string, itemTags: string[], updatedAt: string) => {
    if (type === target.type && id === target.id) return;
    const sharedTags = itemTags.filter((tag) => tags.has(tag.toLowerCase()));
    if (!sharedTags.length) return;
    candidates.push({ type, id, title, tags: itemTags, sharedTags });
  };

  for (const link of data.links) {
    if (!link.archivedAt) add("link", link.id, link.title, link.tags, link.updatedAt);
  }
  for (const tool of data.tools) {
    if (!tool.archivedAt) add("tool", tool.id, tool.name, tool.tags, tool.updatedAt);
  }
  for (const task of data.tasks) {
    if (!task.archivedAt) add("task", task.id, task.title, task.tags, task.updatedAt);
  }
  for (const note of data.notes) {
    if (!note.archivedAt) add("note", note.id, note.title, note.tags, note.updatedAt);
  }
  for (const reminder of data.reminders) {
    if (!reminder.archivedAt) add("reminder", reminder.id, reminder.title, [], reminder.updatedAt);
  }
  for (const doc of data.docs) {
    if (!doc.archivedAt) add("doc", doc.id, doc.title, doc.tags, doc.updatedAt);
  }

  return candidates
    .sort(
      (a, b) =>
        b.sharedTags.length - a.sharedTags.length || a.title.localeCompare(b.title),
    )
    .slice(0, limit);
}
