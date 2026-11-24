import type { WorkspaceData } from "./types";

/**
 * Merge two workspaces instead of replacing one with the other.
 *
 * Waymark is local-first and its only cross-device story is export/import, so
 * "import" must not mean "discard everything I made on this machine". Items are
 * matched by id; when both sides have an id, the newer `updatedAt` wins. Nothing
 * is ever deleted by a merge: an item that exists only locally stays, because a
 * missing id cannot be told apart from "the other copy never had it".
 */

const COLLECTIONS = [
  "links",
  "tools",
  "tasks",
  "notes",
  "reminders",
  "docs",
  "focusSessions",
  "journalEntries",
  "toolComparisons",
  "habits",
] as const;

type Collection = (typeof COLLECTIONS)[number];

interface Stamped {
  id: string;
  updatedAt?: string | null;
  createdAt?: string | null;
}

export interface CollectionStats {
  added: number;
  updated: number;
  kept: number;
}

export interface MergeStats {
  byCollection: Record<Collection, CollectionStats>;
  added: number;
  updated: number;
  kept: number;
}

export interface MergeResult {
  data: WorkspaceData;
  stats: MergeStats;
}

function timestampOf(item: Stamped): number {
  for (const value of [item.updatedAt, item.createdAt]) {
    if (typeof value === "string") {
      const parsed = Date.parse(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return 0;
}

function mergeCollection<T extends Stamped>(local: T[], incoming: T[]): { items: T[]; stats: CollectionStats } {
  const stats: CollectionStats = { added: 0, updated: 0, kept: 0 };
  // Index by id so a large import stays linear; searching the merged array for
  // each candidate made the default import path quadratic (a 20k-item backup
  // meant ~200M comparisons and looked like a hang).
  const indexById = new Map(local.map((item, index) => [item.id, index]));
  const merged = [...local];

  for (const candidate of incoming) {
    const index = indexById.get(candidate.id);
    if (index === undefined) {
      indexById.set(candidate.id, merged.length);
      merged.push(candidate);
      stats.added += 1;
      continue;
    }
    const existing = merged[index]!;
    if (timestampOf(candidate) > timestampOf(existing)) {
      merged[index] = candidate;
      stats.updated += 1;
    } else {
      stats.kept += 1;
    }
  }

  return { items: merged, stats };
}

export function mergeWorkspaces(local: WorkspaceData, incoming: WorkspaceData): MergeResult {
  const byCollection = {} as Record<Collection, CollectionStats>;
  const data: WorkspaceData = { ...local };

  for (const key of COLLECTIONS) {
    // Every collection is an array of id-bearing records in both formats.
    const result = mergeCollection(local[key] as Stamped[], incoming[key] as Stamped[]);
    (data as unknown as Record<string, Stamped[]>)[key] = result.items;
    byCollection[key] = result.stats;
  }

  const dismissed = new Set([...(local.dismissedMatches ?? []), ...(incoming.dismissedMatches ?? [])]);
  data.dismissedMatches = [...dismissed];
  // Keep this machine's preferences: a backup should not silently re-theme the app.
  data.settings = local.settings;
  data.onboarded = Boolean(local.onboarded || incoming.onboarded);
  data.version = Math.max(local.version, incoming.version);

  const totals = Object.values(byCollection).reduce(
    (sum, stats) => ({
      added: sum.added + stats.added,
      updated: sum.updated + stats.updated,
      kept: sum.kept + stats.kept,
    }),
    { added: 0, updated: 0, kept: 0 },
  );

  return { data, stats: { byCollection, ...totals } };
}

/** One-line summary for the import dialog. */
export function describeMerge(stats: MergeStats): string {
  if (stats.added === 0 && stats.updated === 0) {
    return stats.kept > 0
      ? `No changes: all ${stats.kept} matching items are already at least as new here.`
      : "No items to merge.";
  }
  const parts: string[] = [];
  if (stats.added) parts.push(`${stats.added} added`);
  if (stats.updated) parts.push(`${stats.updated} updated`);
  if (stats.kept) parts.push(`${stats.kept} already up to date`);
  return parts.join(", ") + ".";
}
