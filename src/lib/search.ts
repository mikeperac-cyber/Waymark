import type { ItemType, SearchQuery, SearchResult, WorkspaceData } from "./types";
import { COLLECTION } from "./types";
import { loadRecentItems } from "./recent-items";

export type ParsedSearch = {
  /** Free-text terms with operators removed, in their original casing. */
  text: string;
  phrases: string[];
  tags: string[];
  types: ItemType[];
  excluded: string[];
};

const TYPE_ALIASES: Record<string, ItemType> = {
  link: "link",
  links: "link",
  tool: "tool",
  tools: "tool",
  task: "task",
  tasks: "task",
  note: "note",
  notes: "note",
  reminder: "reminder",
  reminders: "reminder",
  doc: "doc",
  docs: "doc",
  document: "doc",
  documents: "doc",
};

/**
 * Splits a query into free text, quoted phrases, tag/type filters and excluded
 * words. Supports `tag:work`, `#work`, `type:task`/`is:task` and `-word`.
 */
export function parseSearchQuery(q: string): ParsedSearch {
  const parsed: ParsedSearch = { text: "", phrases: [], tags: [], types: [], excluded: [] };
  const words: string[] = [];
  for (const token of q.match(/"[^"]*"|[^\s"]+/g) ?? []) {
    if (token.startsWith("\"") && token.endsWith("\"") && token.length > 2) {
      parsed.phrases.push(token.slice(1, -1).toLowerCase());
      continue;
    }
    const negated = token.startsWith("-") && token.length > 1;
    const bare = negated ? token.slice(1) : token;
    const [prefix, value] = splitOperator(bare);
    if (prefix && value) {
      if (prefix === "tag") {
        parsed.tags.push(value);
        continue;
      }
      const type = TYPE_ALIASES[value.toLowerCase()];
      if (type) {
        parsed.types.push(type);
        continue;
      }
    }
    if (bare.startsWith("#") && bare.length > 1) {
      parsed.tags.push(bare.slice(1));
      continue;
    }
    if (negated) parsed.excluded.push(bare.toLowerCase());
    else words.push(token);
  }
  parsed.text = words.join(" ").trim();
  return parsed;
}

function splitOperator(token: string): [string | null, string | null] {
  const at = token.indexOf(":");
  if (at <= 0 || at === token.length - 1) return [null, null];
  const prefix = token.slice(0, at).toLowerCase();
  if (prefix !== "tag" && prefix !== "type" && prefix !== "is") return [null, null];
  return [prefix === "is" ? "type" : prefix, token.slice(at + 1)];
}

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

  const parsed = parseSearchQuery(q);
  const lowerQ = parsed.text.toLowerCase();
  const queryTokens = tokenize(lowerQ);
  const filterOnly = queryTokens.length === 0 && parsed.phrases.length === 0;
  const results: SearchResult[] = [];

  function scoreText(haystack: string): number {
    const lowerH = haystack.toLowerCase();
    if (parsed.excluded.some((word) => lowerH.includes(word))) return 0;
    if (parsed.phrases.some((phrase) => !lowerH.includes(phrase))) return 0;
    if (filterOnly) return 1;
    if (queryTokens.length === 0) return lowerH.includes(lowerQ.trim()) ? 5 : 1;
    if (queryTokens.length === 1) {
      return lowerH.includes(lowerQ.trim()) ? 10 : 0;
    }
    let hits = 0;
    for (const tok of queryTokens) {
      if (lowerH.includes(tok)) hits++;
    }
    if (hits === 0) {
      // Fuzzy fallback: allow small typos in any query token.
      const words = lowerH.split(/[^a-z0-9]+/).filter(Boolean);
      let fuzzyHits = 0;
      for (const tok of queryTokens) {
        if (words.some((w) => editDistance(tok, w) <= Math.max(1, Math.floor(tok.length / 4)))) fuzzyHits++;
      }
      if (fuzzyHits === 0 || fuzzyHits < queryTokens.length) return 0;
      return 5;
    }
    const phraseBonus = lowerH.includes(lowerQ.trim()) ? 5 : 0;
    return Math.round((hits / queryTokens.length) * 10) + phraseBonus;
  }

  function matchTags(itemTags: string[]): boolean {
    return itemTags.some((t) => t.toLowerCase().includes(lowerQ) || queryTokens.some((tok) => t.toLowerCase().includes(tok)));
  }

  // Search links
  for (const link of data.links) {
    const fields: string[] = [];
    const text = `${link.title} ${link.url} ${link.description} ${link.tags.join(" ")}`;
    const sc = scoreText(text);
    if (sc > 0) fields.push("title", "url", "description", "tags");
    if (matchTags(link.tags)) fields.push("tags");
    if (fields.length > 0) {
      results.push({
        id: link.id, type: "link", title: link.title,
        excerpt: truncate(text, 120), score: 100 - fields.length * 10 + sc,
        matchedFields: fields, createdAt: link.createdAt, updatedAt: link.updatedAt,
        tags: link.tags, dueDate: null, favorite: link.favorite, pinned: false,
      });
    }
  }

  // Search tasks
  for (const task of data.tasks) {
    const fields: string[] = [];
    const text = `${task.title} ${task.details} ${task.tags?.join(" ")}`;
    const sc = scoreText(text);
    if (sc > 0) fields.push("title", "details");
    if (matchTags(task.tags ?? [])) fields.push("tags");
    if (fields.length > 0) {
      results.push({
        id: task.id, type: "task", title: task.title,
        excerpt: truncate(text, 120), score: 100 - fields.length * 10 + sc,
        matchedFields: fields, createdAt: task.createdAt, updatedAt: task.updatedAt,
        tags: task.tags ?? [], dueDate: task.dueDate, favorite: false, pinned: false,
      });
    }
  }

  // Search notes
  for (const note of data.notes) {
    const fields: string[] = [];
    const text = `${note.title} ${note.body} ${note.tags.join(" ")}`;
    const sc = scoreText(text);
    if (sc > 0) fields.push("title", "body");
    if (matchTags(note.tags)) fields.push("tags");
    if (fields.length > 0) {
      results.push({
        id: note.id, type: "note", title: note.title,
        excerpt: truncate(text, 120), score: 100 - fields.length * 10 + sc,
        matchedFields: fields, createdAt: note.createdAt, updatedAt: note.updatedAt,
        tags: note.tags, dueDate: null, favorite: false, pinned: note.pinned,
      });
    }
  }

  // Search reminders
  for (const reminder of data.reminders) {
    const fields: string[] = [];
    const text = `${reminder.title} ${reminder.message}`;
    const sc = scoreText(text);
    if (sc > 0) fields.push("title", "message");
    if (fields.length > 0) {
      results.push({
        id: reminder.id, type: "reminder", title: reminder.title,
        excerpt: truncate(text, 120), score: 100 - fields.length * 10 + sc,
        matchedFields: fields, createdAt: reminder.createdAt, updatedAt: reminder.updatedAt,
        tags: [], dueDate: null, favorite: false, pinned: false,
      });
    }
  }

  // Search docs
  for (const doc of data.docs) {
    const fields: string[] = [];
    const text = `${doc.title} ${doc.body} ${doc.preview} ${doc.tags.join(" ")} ${doc.attachments.map((a) => a.originalName).join(" ")}`;
    const sc = scoreText(text);
    if (sc > 0) fields.push("title", "body", "attachments");
    if (matchTags(doc.tags)) fields.push("tags");
    if (fields.length > 0) {
      results.push({
        id: doc.id, type: "doc", title: doc.title,
        excerpt: truncate(text, 120), score: 100 - fields.length * 10 + sc,
        matchedFields: fields, createdAt: doc.createdAt, updatedAt: doc.updatedAt,
        tags: doc.tags, dueDate: null, favorite: false, pinned: false,
      });
    }
  }

  // Search tools
  for (const tool of data.tools) {
    const fields: string[] = [];
    const text = `${tool.name} ${tool.description} ${tool.category} ${tool.tags.join(" ")}`;
    const sc = scoreText(text);
    if (sc > 0) fields.push("name", "description", "category");
    if (matchTags(tool.tags)) fields.push("tags");
    if (fields.length > 0) {
      results.push({
        id: tool.id, type: "tool", title: tool.name,
        excerpt: truncate(text, 120), score: 100 - fields.length * 10 + sc,
        matchedFields: fields, createdAt: tool.createdAt, updatedAt: tool.updatedAt,
        tags: tool.tags, dueDate: null, favorite: false, pinned: false,
      });
    }
  }

  // Apply tag filter: keep only results carrying every requested tag.
  const wantedTags = [...(query.tags ?? []), ...parsed.tags];
  const tagFiltered =
    wantedTags.length === 0
      ? results
      : results.filter((r) =>
          wantedTags.every((t) =>
            (r.tags ?? []).some((rt) => rt.toLowerCase() === t.toLowerCase()),
          ),
        );

  // Apply an inline `type:` filter (repeat the operator for several types).
  const wantedTypes = new Set<ItemType>(parsed.types);
  const typeFiltered = wantedTypes.size === 0
    ? tagFiltered
    : tagFiltered.filter((r) => wantedTypes.has(r.type));

  // Apply scope filter (scope values are plural collection names)
  const scoped = scope === "all" ? typeFiltered : typeFiltered.filter((r) => COLLECTION[r.type] === scope);

  const recentIds = new Set(loadRecentItems().map((x) => `${x.type}:${x.id}`));

  const boost = (r: SearchResult) =>
    (r.favorite ? 12 : 0) + (r.pinned ? 12 : 0) + (recentIds.has(`${r.type}:${r.id}`) ? 6 : 0);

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
    return b.score + boost(b) - (a.score + boost(a));
  });

  return sorted.slice(query.offset, query.offset + query.limit);
}

/** Split a lowercased query string into tokens, stripping common stopwords. */
function tokenize(q: string): string[] {
  const STOP = new Set(["the", "a", "an", "is", "are", "was", "were", "in", "on", "at", "to", "for", "of", "and", "or", "it", "this", "that", "with", "from"]);
  return q.split(/\s+/).filter((t) => t.length > 1 && !STOP.has(t));
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
    }
    prev = cur;
  }
  return prev[b.length]!;
}

function truncate(text: string, max: number): string {
  const t = text.trim().replace(/\s+/g, " ");
  if (t.length <= max) return t;
  return t.slice(0, max - 3) + "...";
}