import type { SearchQuery, SearchResult, WorkspaceData } from "./types";
import { COLLECTION } from "./types";

export function emptySearchQuery(): SearchQuery {
  return {
    scope: "all",
    q: "",
    tags: [],
    sort: "relevance",
    limit: 30,
    offset: 0,
  };
}

export function runUnifiedSearch(query: SearchQuery, data: WorkspaceData): SearchResult[] {
  const { q, scope, sort } = query;
  if (!q.trim()) return [];

  const lowerQ = q.toLowerCase();
  const results: SearchResult[] = [];

  // Search links
  for (const link of data.links) {
    const fields = [];
    const text = `${link.title} ${link.url} ${link.description} ${link.tags.join(" ")}`;
    if (text.toLowerCase().includes(lowerQ)) {
      fields.push("title", "url", "description", "tags");
    }
    if (link.tags.some((t) => t.toLowerCase().includes(lowerQ))) {
      fields.push("tags");
    }
    if (fields.length > 0) {
      results.push({
        id: link.id,
        type: "link",
        title: link.title,
        excerpt: truncate(text, 120),
        score: 100 - fields.length * 10,
        matchedFields: fields,
        createdAt: link.createdAt,
        updatedAt: link.updatedAt,
        tags: link.tags,
        dueDate: null,
        favorite: link.favorite,
        pinned: false,
      });
    }
  }

  // Search tasks
  for (const task of data.tasks) {
    const fields = [];
    const text = `${task.title} ${task.details} ${task.tags?.join(" ")}`;
    if (text.toLowerCase().includes(lowerQ)) {
      fields.push("title", "details");
    }
    if ((task.tags ?? []).some((t) => t.toLowerCase().includes(lowerQ))) {
      fields.push("tags");
    }
    if (fields.length > 0) {
      results.push({
        id: task.id,
        type: "task",
        title: task.title,
        excerpt: truncate(text, 120),
        score: 100 - fields.length * 10,
        matchedFields: fields,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
        tags: task.tags ?? [],
        dueDate: task.dueDate,
        favorite: false,
        pinned: false,
      });
    }
  }

  // Search notes
  for (const note of data.notes) {
    const fields = [];
    const text = `${note.title} ${note.body} ${note.tags.join(" ")}`;
    if (text.toLowerCase().includes(lowerQ)) {
      fields.push("title", "body");
    }
    if (note.tags.some((t) => t.toLowerCase().includes(lowerQ))) {
      fields.push("tags");
    }
    if (fields.length > 0) {
      results.push({
        id: note.id,
        type: "note",
        title: note.title,
        excerpt: truncate(text, 120),
        score: 100 - fields.length * 10,
        matchedFields: fields,
        createdAt: note.createdAt,
        updatedAt: note.updatedAt,
        tags: note.tags,
        dueDate: null,
        favorite: false,
        pinned: note.pinned,
      });
    }
  }

  // Search reminders
  for (const reminder of data.reminders) {
    const fields: string[] = [];
    const text = `${reminder.title} ${reminder.message}`;
    if (text.toLowerCase().includes(lowerQ)) {
      fields.push("title", "message");
    }
    if (fields.length > 0) {
      results.push({
        id: reminder.id,
        type: "reminder",
        title: reminder.title,
        excerpt: truncate(text, 120),
        score: 100 - fields.length * 10,
        matchedFields: fields,
        createdAt: reminder.createdAt,
        updatedAt: reminder.updatedAt,
        tags: [],
        dueDate: null,
        favorite: false,
        pinned: false,
      });
    }
  }

  // Search tools
  for (const tool of data.tools) {
    const fields = [];
    const text = `${tool.name} ${tool.description} ${tool.category} ${tool.tags.join(" ")}`;
    if (text.toLowerCase().includes(lowerQ)) {
      fields.push("name", "description", "category");
    }
    if (tool.tags.some((t) => t.toLowerCase().includes(lowerQ))) {
      fields.push("tags");
    }
    if (fields.length > 0) {
      results.push({
        id: tool.id,
        type: "tool",
        title: tool.name,
        excerpt: truncate(text, 120),
        score: 100 - fields.length * 10,
        matchedFields: fields,
        createdAt: tool.createdAt,
        updatedAt: tool.updatedAt,
        tags: tool.tags,
        dueDate: null,
        favorite: false,
        pinned: false,
      });
    }
  }

  // Apply scope filter (scope values are plural collection names)
  const scoped = scope === "all" ? results : results.filter((r) => COLLECTION[r.type] === scope);

  // Sort
  const sorted = [...scoped].sort((a, b) => {
    if (sort === "date-desc") return b.updatedAt.localeCompare(a.updatedAt);
    if (sort === "date-asc") return a.updatedAt.localeCompare(b.updatedAt);
    if (sort === "due-date-asc") {
      const ad = a.dueDate ?? "9999-99-99";
      const bd = b.dueDate ?? "9999-99-99";
      return ad.localeCompare(bd);
    }
    if (sort === "favorited") {
      if (a.favorite && !b.favorite) return -1;
      if (!a.favorite && b.favorite) return 1;
    }
    return b.score - a.score;
  });

  return sorted.slice(query.offset, query.offset + query.limit);
}

function truncate(text: string, max: number): string {
  const t = text.trim().replace(/\s+/g, " ");
  if (t.length <= max) return t;
  return t.slice(0, max - 3) + "...";
}