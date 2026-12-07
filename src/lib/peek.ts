import type { ItemType, WorkspaceData } from "./types";
import { COLLECTION } from "./types";

export type PeekLaneEntry = { type: ItemType; id: string; title: string };

type LaneItem = { id: string; updatedAt?: string; archivedAt?: string | null; title?: string; name?: string };

/**
 * The collection lane the quick-look drawer walks: live items of the same type,
 * newest changes first. Returns the entries plus the current item's index (-1
 * when it has been archived or removed while open).
 */
export function peekLane(
  data: WorkspaceData,
  type: ItemType,
  id: string,
): { entries: PeekLaneEntry[]; index: number } {
  const items = data[COLLECTION[type]] as unknown as LaneItem[];
  const entries = items
    .filter((item) => !item.archivedAt)
    .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))
    .map((item) => ({ type, id: item.id, title: item.title ?? item.name ?? "" }));
  return { entries, index: entries.findIndex((entry) => entry.id === id) };
}
