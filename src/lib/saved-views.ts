import { useSyncExternalStore } from "react";
import type { SearchScope, SearchSort } from "./types";

export interface SavedView {
  id: string;
  name: string;
  icon: string;
  scope: SearchScope;
  q: string;
  tags: string[];
  sort: SearchSort;
  /** Show this view in the sidebar for one-click access */
  pinned: boolean;
  createdAt: string;
  useCount: number;
}

const SV_KEY = "waymark-saved-views-v1";

const SCOPES: SearchScope[] = ["all", "links", "tools", "tasks", "notes", "reminders", "docs"];
const SORTS: SearchSort[] = ["relevance", "date-desc", "date-asc", "due-date-asc", "favorited"];

function coerceView(v: SavedView): SavedView {
  return {
    id: v.id,
    name: typeof v.name === "string" ? v.name : "",
    icon: typeof v.icon === "string" ? v.icon : "bookmark",
    scope: SCOPES.includes(v.scope) ? v.scope : "all",
    q: typeof v.q === "string" ? v.q : "",
    tags: Array.isArray(v.tags) ? v.tags.filter((t): t is string => typeof t === "string") : [],
    sort: SORTS.includes(v.sort) ? v.sort : "relevance",
    pinned: v.pinned === true,
    createdAt: typeof v.createdAt === "string" ? v.createdAt : new Date(0).toISOString(),
    useCount: Number.isFinite(v.useCount) ? v.useCount : 0,
  };
}

export function loadSavedViews(): SavedView[] {
  try {
    const raw = localStorage.getItem(SV_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (v): v is SavedView =>
          !!v && typeof v === "object" && typeof (v as SavedView).id === "string",
      )
      .map(coerceView);
  } catch {
    return [];
  }
}

/* ---------- Live saved views ----------
 * The sidebar and the Saved views page both read this list, so writes go
 * through a cached snapshot + subscriber list. Without it, pinning a view in
 * one place would not show up in the other until a reload.
 */

let cache: SavedView[] | null = null;
const listeners = new Set<() => void>();

function emit(next: SavedView[]): void {
  cache = next;
  listeners.forEach((listener) => listener());
}

/** Current saved views, cached so useSyncExternalStore sees a stable value. */
export function getSavedViews(): SavedView[] {
  if (!cache) cache = loadSavedViews();
  return cache;
}

export function subscribeSavedViews(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function saveSavedViews(views: SavedView[]): void {
  emit(views);
  try {
    localStorage.setItem(SV_KEY, JSON.stringify(views));
  } catch {
    // silently ignore quota errors
  }
}

export function createSavedView(
  name: string,
  scope: SearchScope,
  q: string,
  tags: string[],
  sort: SearchSort,
  pinned = false,
): SavedView {
  return {
    id: `sv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    icon: "bookmark",
    scope,
    q,
    tags,
    sort,
    pinned,
    createdAt: new Date().toISOString(),
    useCount: 0,
  };
}

export function deleteSavedView(id: string): SavedView[] {
  const views = getSavedViews().filter((v) => v.id !== id);
  saveSavedViews(views);
  return views;
}

export function setSavedViewPinned(id: string, pinned: boolean): SavedView[] {
  const views = getSavedViews().map((v) => (v.id === id ? { ...v, pinned } : v));
  saveSavedViews(views);
  return views;
}

export function recordViewUse(id: string): SavedView[] {
  const views = getSavedViews().map((v) =>
    v.id === id ? { ...v, useCount: v.useCount + 1 } : v,
  );
  saveSavedViews(views);
  return views;
}

/** React binding for the saved-view list (sidebar pins, Saved views page). */
export function useSavedViews(): SavedView[] {
  return useSyncExternalStore(subscribeSavedViews, getSavedViews, getSavedViews);
}
