import type { WorkspaceData, VersionHistoryEntry, ItemType } from "./types";
import { uid } from "./id";

export function recordVersion(
  data: WorkspaceData,
  itemType: ItemType,
  itemId: string,
  title: string,
  snapshot: unknown,
): WorkspaceData {
  const entry: VersionHistoryEntry = {
    id: uid(),
    itemType,
    itemId,
    title,
    snapshot: JSON.stringify(snapshot),
    createdAt: new Date().toISOString(),
  };
  const history = [entry, ...(data.versionHistory ?? [])].slice(0, 500);
  return { ...data, versionHistory: history };
}

export function versionsForItem(data: WorkspaceData, itemType: ItemType, itemId: string): VersionHistoryEntry[] {
  return (data.versionHistory ?? []).filter((entry) => entry.itemType === itemType && entry.itemId === itemId);
}

export function restoreVersion(data: WorkspaceData, entryId: string): { data: WorkspaceData; entry: VersionHistoryEntry | null } {
  const entry = (data.versionHistory ?? []).find((item) => item.id === entryId) ?? null;
  if (!entry) return { data, entry: null };
  return { data, entry };
}