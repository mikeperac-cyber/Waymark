export interface RecentItem {
  type: string;
  id: string;
  title: string;
  at: string;
}

const KEY = "waymark.recentItems.v1";

export function loadRecentItems(): RecentItem[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x) => x && typeof x.type === "string" && typeof x.id === "string");
  } catch {
    return [];
  }
}

export function recordRecentItem(type: string, id: string, title: string): void {
  try {
    const items = loadRecentItems().filter((x) => !(x.type === type && x.id === id));
    items.unshift({ type, id, title, at: new Date().toISOString() });
    localStorage.setItem(KEY, JSON.stringify(items.slice(0, 8)));
    window.dispatchEvent(new Event("waymark:recent-items"));
  } catch {
    // ignore
  }
}

export function subscribeRecentItems(listener: () => void): () => void {
  const handler = () => listener();
  window.addEventListener("waymark:recent-items", handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener("waymark:recent-items", handler);
    window.removeEventListener("storage", handler);
  };
}
