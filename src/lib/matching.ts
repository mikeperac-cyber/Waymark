import type { LinkItem, Tool, Note, WorkspaceData, ID, ParentRef, ItemType } from "./types";
import { normalizeUrl, rootDomain, hostOf } from "./url";
import {
  bigrams,
  diceFromSets,
  jaccardFromSets,
  tokens,
  normalizeText,
  numericSignature,
} from "./similarity";

interface NameIndex {
  norm: string;
  bigrams: Set<string>;
  tokens: Set<string>;
  numbers: string;
}

function indexName(s: string): NameIndex {
  return {
    norm: normalizeText(s),
    bigrams: bigrams(s),
    tokens: new Set(tokens(s)),
    numbers: numericSignature(s),
  };
}

function indexedTitleSimilarity(a: NameIndex, b: NameIndex): number {
  if (!a.norm || !b.norm) return 0;
  if (a.norm === b.norm) return 1;
  if (!a.bigrams.size || !b.bigrams.size) return 0;
  return Math.max(diceFromSets(a.bigrams, b.bigrams), jaccardFromSets(a.tokens, b.tokens));
}

export interface DuplicatePair {
  kind: "exact" | "page" | "similar";
  a: LinkItem;
  b: LinkItem;
  score: number;
  reason: string;
}

/** Dismissal key is order-independent so it survives either merge direction. */
export function pairKey(a: ID, b: ID): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

interface IndexedLink {
  item: LinkItem;
  norm: string;
  page: string;
  domain: string;
  titleBigrams: Set<string>;
  titleTokens: Set<string>;
  titleNumbers: string;
}

/** Find duplicate or near-duplicate links with precomputed indices and O(1) dismissal lookup. */
export function findDuplicateLinks(links: LinkItem[], dismissed: string[]): DuplicatePair[] {
  const active = links.filter((l) => !l.archivedAt);
  if (active.length < 2) return [];

  const dismissedSet = new Set(dismissed);
  const pairs: DuplicatePair[] = [];

  const byNorm = new Map<string, LinkItem[]>();
  const byPage = new Map<string, LinkItem[]>();
  const byDomain = new Map<string, IndexedLink[]>();

  for (const l of active) {
    const norm = normalizeUrl(l.url);
    const qIdx = norm.indexOf("?");
    const page = qIdx === -1 ? norm : norm.slice(0, qIdx);
    const domain = rootDomain(l.url);

    let normGroup = byNorm.get(norm);
    if (!normGroup) {
      normGroup = [];
      byNorm.set(norm, normGroup);
    }
    normGroup.push(l);

    let pageGroup = byPage.get(page);
    if (!pageGroup) {
      pageGroup = [];
      byPage.set(page, pageGroup);
    }
    pageGroup.push(l);

    if (domain) {
      let domainGroup = byDomain.get(domain);
      if (!domainGroup) {
        domainGroup = [];
        byDomain.set(domain, domainGroup);
      }
      domainGroup.push({
        item: l,
        norm,
        page,
        domain,
        titleBigrams: bigrams(l.title),
        titleTokens: new Set(tokens(l.title)),
        titleNumbers: numericSignature(l.title),
      });
    }
  }

  const seen = new Set<string>();
  for (const group of byNorm.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i]!;
        const b = group[j]!;
        const key = pairKey(a.id, b.id);
        seen.add(key);
        if (dismissedSet.has(key)) continue;
        pairs.push({ kind: "exact", a, b, score: 1, reason: "Same address" });
      }
    }
  }

  for (const group of byPage.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i]!;
        const b = group[j]!;
        const key = pairKey(a.id, b.id);
        if (seen.has(key)) continue;
        seen.add(key);
        if (dismissedSet.has(key)) continue;
        pairs.push({ kind: "page", a, b, score: 0.9, reason: "Same page, different parameters" });
      }
    }
  }

  // Title-similar pairs on the same domain using precomputed bigrams & token sets
  for (const group of byDomain.values()) {
    if (group.length < 2 || group.length > 200) continue;
    for (let i = 0; i < group.length; i++) {
      const a = group[i]!;
      for (let j = i + 1; j < group.length; j++) {
        const b = group[j]!;
        const key = pairKey(a.item.id, b.item.id);
        if (seen.has(key) || dismissedSet.has(key)) continue;
        // "Unit 1" and "Unit 2" are different lessons, not duplicates.
        if (a.titleNumbers !== b.titleNumbers) continue;
        const score = Math.max(
          diceFromSets(a.titleBigrams, b.titleBigrams),
          jaccardFromSets(a.titleTokens, b.titleTokens),
        );
        if (score >= 0.72) {
          seen.add(key);
          pairs.push({ kind: "similar", a: a.item, b: b.item, score, reason: "Very similar titles" });
        }
      }
    }
  }

  return pairs.sort((x, y) => y.score - x.score);
}

export interface LinkToolMatch {
  link: LinkItem;
  tool: Tool;
  score: number;
  reasons: string[];
}

/** Suggest tools a saved link probably belongs to using precomputed features. */
export function matchLinksToTools(links: LinkItem[], tools: Tool[]): LinkToolMatch[] {
  const activeLinks = links.filter((l) => !l.archivedAt);
  const activeTools = tools.filter((t) => !t.archivedAt);
  if (!activeLinks.length || !activeTools.length) return [];

  const preparedTools = activeTools.map((tool) => ({
    tool,
    host: hostOf(tool.url),
    domain: rootDomain(tool.url),
    nameBigrams: bigrams(tool.name),
    nameTokens: tokens(tool.name),
    nameTokenSet: new Set(tokens(tool.name)),
    tagSet: new Set(tool.tags),
  }));

  const matches: LinkToolMatch[] = [];

  for (const link of activeLinks) {
    const linkHost = hostOf(link.url);
    const linkDomain = linkHost ? rootDomain(link.url) : "";
    const titleBigrams = bigrams(link.title);
    const titleTokenSet = new Set(tokens(link.title));
    const descTokenSet = new Set(tokens(`${link.title} ${link.description}`));
    const linkTagSet = new Set(link.tags);
    const linkedToolSet = new Set(link.toolIds);

    for (const pt of preparedTools) {
      if (linkedToolSet.has(pt.tool.id)) continue;
      const reasons: string[] = [];
      let score = 0;

      if (linkHost && pt.host && linkDomain && linkDomain === pt.domain) {
        score += 0.6;
        reasons.push("Same website");
      }
      const tScore = Math.max(
        diceFromSets(titleBigrams, pt.nameBigrams),
        jaccardFromSets(titleTokenSet, pt.nameTokenSet),
      );
      if (tScore >= 0.6) {
        score += tScore * 0.5;
        reasons.push("Similar names");
      }
      const tagOverlap = jaccardFromSets(linkTagSet, pt.tagSet);
      if (tagOverlap > 0) {
        score += tagOverlap * 0.3;
        reasons.push("Shared tags");
      }
      if (pt.nameTokens.length && pt.nameTokens.every((t) => descTokenSet.has(t))) {
        score += 0.25;
        reasons.push("Name appears in the link text");
      }

      if (score >= 0.55) matches.push({ link, tool: pt.tool, score, reasons });
    }
  }
  return matches.sort((a, b) => b.score - a.score);
}

export type MergeField = "title" | "description" | "tags" | "status" | "favorite" | "url";

export interface MergeChoices {
  keepId: ID;
  title: string;
  description: string;
  tags: string[];
  status: LinkItem["status"];
  favorite: boolean;
  url: string;
}

/** Merge link `other` into the kept link per user choices. Returns the merged link. */
export function mergeLinks(keep: LinkItem, other: LinkItem, choices: MergeChoices): LinkItem {
  return {
    ...keep,
    url: choices.url,
    title: choices.title,
    description: choices.description,
    tags: [...new Set([...choices.tags])],
    status: choices.status,
    favorite: choices.favorite,
    toolIds: [...new Set([...keep.toolIds, ...other.toolIds])],
    visits: keep.visits + other.visits,
    lastVisitedAt:
      keep.lastVisitedAt && other.lastVisitedAt
        ? keep.lastVisitedAt > other.lastVisitedAt
          ? keep.lastVisitedAt
          : other.lastVisitedAt
        : (keep.lastVisitedAt ?? other.lastVisitedAt),
    createdAt: keep.createdAt < other.createdAt ? keep.createdAt : other.createdAt,
    updatedAt: new Date().toISOString(),
  };
}

/** Re-point every parent reference in the workspace from `fromId` to `toId`. */
export function repointParents(
  data: WorkspaceData,
  fromType: ItemType,
  fromId: ID,
  toType: ItemType,
  toId: ID,
): WorkspaceData {
  const fix = (p: ParentRef | null): ParentRef | null =>
    p && p.type === fromType && p.id === fromId ? { type: toType as ParentRef["type"], id: toId } : p;
  return {
    ...data,
    tasks: data.tasks.map((t) => ({ ...t, parent: fix(t.parent) })),
    notes: data.notes.map((n) => ({ ...n, parent: fix(n.parent) })),
    reminders: data.reminders.map((r) => ({ ...r, parent: fix(r.parent) })),
    docs: data.docs.map((d) => ({ ...d, parent: fix(d.parent) })),
  };
}

/* ---------- Tool & note duplicate detection ---------- */

export interface ToolDuplicatePair {
  a: Tool;
  b: Tool;
  score: number;
  reason: string;
}

/** Find duplicate or near-duplicate tools by normalised URL and name similarity. */
export function findDuplicateTools(tools: Tool[], dismissed: string[]): ToolDuplicatePair[] {
  const active = tools.filter((t) => !t.archivedAt);
  if (active.length < 2) return [];

  const dismissedSet = new Set(dismissed);
  const pairs: ToolDuplicatePair[] = [];
  const seen = new Set<string>();

  const byNormUrl = new Map<string, Tool[]>();
  for (const t of active) {
    const norm = t.url ? normalizeUrl(t.url) : "";
    if (!norm) continue;
    let group = byNormUrl.get(norm);
    if (!group) {
      group = [];
      byNormUrl.set(norm, group);
    }
    group.push(t);
  }

  for (const group of byNormUrl.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i]!;
        const b = group[j]!;
        const key = `tool:${pairKey(a.id, b.id)}`;
        seen.add(key);
        if (dismissedSet.has(key)) continue;
        pairs.push({ a, b, score: 1, reason: "Same website" });
      }
    }
  }

  // Name-similar pairs, only for tools without a matching URL group.
  // Cap the O(n²) comparison scan (same bound as findDuplicateLinks groups).
  // Scan the 200 most recently touched tools so coverage is deterministic
  // (insertion order would otherwise decide which tools are ever compared),
  // and index only the scanned subset.
  const byRecency = [...active].sort((x, y) => (y.updatedAt || "").localeCompare(x.updatedAt || ""));
  const scanList = byRecency.length > 200 ? byRecency.slice(0, 200) : byRecency;
  const nameIndex = scanList.map((t) => indexName(t.name));
  const scanCount = scanList.length;
  for (let i = 0; i < scanCount; i++) {
    const a = scanList[i]!;
    const ai = nameIndex[i]!;
    for (let j = i + 1; j < scanCount; j++) {
      // Must come from scanList: active has a different order, so pairing it by
      // index would compare one tool with another one's indexed name.
      const b = scanList[j]!;
      const key = `tool:${pairKey(a.id, b.id)}`;
      if (seen.has(key)) continue;
      if (dismissedSet.has(key)) continue;
      const bi = nameIndex[j]!;
      if (ai.numbers !== bi.numbers) continue;
      const sim = indexedTitleSimilarity(ai, bi);
      if (sim >= 0.85) {
        pairs.push({ a, b, score: sim, reason: "Very similar names" });
      }
    }
  }
  return pairs.sort((x, y) => y.score - x.score);
}

export interface NoteDuplicatePair {
  a: Note;
  b: Note;
  score: number;
  reason: string;
}

/** Find near-duplicate notes by title similarity (and body bigrams for identical titles). */
export function findDuplicateNotes(notes: Note[], dismissed: string[]): NoteDuplicatePair[] {
  const active = notes.filter((n) => !n.archivedAt && (n.title.trim() || n.body.trim()));
  if (active.length < 2) return [];

  const dismissedSet = new Set(dismissed);
  const pairs: NoteDuplicatePair[] = [];

  // Cap the O(n²) comparison scan (same bound as findDuplicateLinks groups);
  // full note bodies make per-pair bigram work especially expensive.
  // Compare the 200 most recently touched notes for deterministic coverage.
  const byRecency = [...active].sort((x, y) => (y.updatedAt || "").localeCompare(x.updatedAt || ""));
  const capped = byRecency.length > 200 ? byRecency.slice(0, 200) : byRecency;

  const prepared = capped.map((n) => {
    const text = `${n.title} ${n.body}`;
    return {
      note: n,
      title: indexName(n.title),
      textNorm: normalizeText(text),
      textBigrams: bigrams(text),
      textNumbers: numericSignature(text),
    };
  });

  for (let i = 0; i < prepared.length; i++) {
    const a = prepared[i]!;
    for (let j = i + 1; j < prepared.length; j++) {
      const b = prepared[j]!;
      const key = `note:${pairKey(a.note.id, b.note.id)}`;
      if (dismissedSet.has(key)) continue;

      const untitled = !a.note.title.trim() || !b.note.title.trim();
      if (untitled ? a.textNumbers !== b.textNumbers : a.title.numbers !== b.title.numbers) continue;

      const titleSim = indexedTitleSimilarity(a.title, b.title);
      let bodySim: number;
      if (!a.textNorm || !b.textNorm) bodySim = 0;
      else if (a.textNorm === b.textNorm) bodySim = 1;
      else if (!a.textBigrams.size || !b.textBigrams.size) bodySim = 0;
      else bodySim = diceFromSets(a.textBigrams, b.textBigrams);
      if (untitled ? bodySim < 0.9 : titleSim < 0.85) continue;

      const sameBody = a.note.body === b.note.body;
      const finalBodySim = sameBody ? 1 : bodySim;
      const reason =
        sameBody || finalBodySim >= 0.9
          ? titleSim >= 0.999
            ? "Same title, nearly identical body"
            : "Very similar titles and bodies"
          : "Same title";
      pairs.push({ a: a.note, b: b.note, score: titleSim, reason });
    }
  }
  return pairs.sort((x, y) => y.score - x.score);
}

/**
 * Merge tool `other` into the kept tool: union tags, keep the higher rating,
 * carry over steps from both and re-point any children to the kept tool.
 */
export function mergeTools(keep: Tool, other: Tool): Tool {
  return {
    ...keep,
    tags: [...new Set([...keep.tags, ...other.tags])],
    rating: Math.max(keep.rating, other.rating),
    steps: [...keep.steps, ...other.steps],
    createdAt: keep.createdAt < other.createdAt ? keep.createdAt : other.createdAt,
    updatedAt: new Date().toISOString(),
  };
}
