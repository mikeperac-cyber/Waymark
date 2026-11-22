import type { SearchScope, SearchSort } from "./types";

export interface SavedView {
  id: string;
  name: string;
  icon: string;
  scope: SearchScope;
  tags: string[];
  sort: SearchSort;
  createdAt: string;
  useCount: number;
}

const SV_KEY = "waymark-saved-views-v1";

export function loadSavedViews(): SavedView[] {
  try {
    const raw = localStorage.getItem(SV_KEY);
    return raw ? (JSON.parse(raw) as SavedView[]) : [];
  } catch {
    return [];
  }
}

export function saveSavedViews(views: SavedView[]): void {
  try {
    localStorage.setItem(SV_KEY, JSON.stringify(views));
  } catch {
    // silently ignore quota errors
  }
}

export function createSavedView(name: string, scope: SearchScope, tags: string[], sort: SearchSort): SavedView {
  return {
    id: `sv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    icon: "bookmark",
    scope,
    tags,
    sort,
    createdAt: new Date().toISOString(),
    useCount: 0,
  };
}

export function deleteSavedView(id: string): SavedView[] {
  const views = loadSavedViews().filter((v) => v.id !== id);
  saveSavedViews(views);
  return views;
}

export function recordViewUse(id: string): SavedView[] {
  const views = loadSavedViews().map((v) =>
    v.id === id ? { ...v, useCount: v.useCount + 1 } : v,
  );
  saveSavedViews(views);
  return views;
}
