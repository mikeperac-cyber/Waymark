import { useState } from "react";
import { Bookmark, BookmarkCheck, Trash2, Search, Plus } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { PageHeader, Button, btnPrimary, inputCls, Field, Select, EmptyState } from "@/components/common";
import {
  useSavedViews,
  saveSavedViews,
  createSavedView,
  deleteSavedView,
  recordViewUse,
  setSavedViewPinned,
  type SavedView,
} from "@/lib/saved-views";
import type { SearchScope, SearchSort } from "@/lib/types";
import { cn } from "@/lib/utils";

const SCOPES: { value: SearchScope; label: string }[] = [
  { value: "all", label: "All collections" },
  { value: "links", label: "Links" },
  { value: "tasks", label: "Tasks" },
  { value: "notes", label: "Notes" },
  { value: "reminders", label: "Reminders" },
  { value: "tools", label: "Tools" },
  { value: "docs", label: "Documents" },
];

const SORTS: { value: SearchSort; label: string }[] = [
  { value: "relevance", label: "Relevance" },
  { value: "date-desc", label: "Newest first" },
  { value: "date-asc", label: "Oldest first" },
  { value: "due-date-asc", label: "Due date" },
  { value: "favorited", label: "Favorited" },
];

export function SavedViewsPage() {
  const searchQuery = useStore((s) => s.searchQuery);
  const setSearchQuery = useStore((s) => s.setSearchQuery);
  const views = useSavedViews();
  const [name, setName] = useState("");
  const [q, setQ] = useState(searchQuery.q);
  const [scope, setScope] = useState<SearchScope>(searchQuery.scope);
  const [sort, setSort] = useState<SearchSort>(searchQuery.sort);
  const [pinNew, setPinNew] = useState(false);

  const applyView = (v: SavedView) => {
    setSearchQuery({ q: v.q, scope: v.scope, tags: v.tags, sort: v.sort });
    recordViewUse(v.id);
    toast.success(`Applied "${v.name}" filter`);
  };

  const removeView = (id: string) => {
    deleteSavedView(id);
    toast.dismiss();
  };

  const saveCurrentView = () => {
    if (!name.trim()) { toast.error("Give your view a name."); return; }
    const v = createSavedView(name.trim(), scope, q.trim(), searchQuery.tags, sort, pinNew);
    saveSavedViews([...views, v]);
    setName("");
    setPinNew(false);
    toast.success(`Saved view "${v.name}"`);
  };

  return (
    <>
      <PageHeader
        title="Saved views"
        count={views.length}
        description="Reusable searches — a scope, a sort, and optional tags — that reopen in one click or pin to the sidebar."
      />
      <div className="max-w-3xl space-y-6">
        {/* Save current filters */}
        <section className="surface space-y-3 p-4">
          <h2 className="font-display text-base font-semibold tracking-[-0.01em]">Save current filters as a view</h2>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Name">
              <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Urgent tasks…" />
            </Field>
            <Field label="Search text">
              <input className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Optional keyword…" />
            </Field>
            <Field label="Scope">
              <Select value={scope} onChange={setScope} options={SCOPES} />
            </Field>
            <Field label="Sort by">
              <Select value={sort} onChange={setSort} options={SORTS} />
            </Field>
          </div>
          {searchQuery.tags.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Tags included: {searchQuery.tags.map((t) => `#${t}`).join(", ")}
            </p>
          )}
          <div className="flex items-center gap-3">
            <button className={btnPrimary} onClick={saveCurrentView}>
              <Plus className="h-4 w-4" /> Save view
            </button>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <input
                type="checkbox"
                className="h-3.5 w-3.5 accent-[var(--signal)]"
                checked={pinNew}
                onChange={(e) => setPinNew(e.target.checked)}
              />
              Pin to sidebar
            </label>
          </div>
        </section>

        {/* Existing views */}
        {views.length === 0 ? (
          <EmptyState compact icon={<Bookmark className="h-5 w-5" />} title="No saved views yet" body="Name a set of filters above and it appears here, ready to reopen in one click." hue="curate" />
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border">
            {[...views].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.useCount - a.useCount).map((v) => (
              <div key={v.id} className="flex items-center gap-3 px-4 py-3">
                {v.pinned ? (
                  <BookmarkCheck className="h-4 w-4 shrink-0 text-signal" />
                ) : (
                  <Bookmark className="h-4 w-4 shrink-0 text-signal" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{v.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {SCOPES.find((s) => s.value === v.scope)?.label}
                    {v.q && ` · "${v.q}"`}
                    {v.tags.length > 0 && ` · ${v.tags.map((t) => `#${t}`).join(" ")}`}
                    {v.pinned && " · pinned"}
                    {v.useCount > 0 && ` · used ${v.useCount}×`}
                  </p>
                </div>
                <button
                  type="button"
                  className={cn(
                    "rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground",
                    v.pinned && "text-signal",
                  )}
                  onClick={() => {
                    setSavedViewPinned(v.id, !v.pinned);
                    toast.success(v.pinned ? "Unpinned from sidebar" : "Pinned to sidebar");
                  }}
                  aria-pressed={v.pinned}
                  title={v.pinned ? "Unpin from sidebar" : "Pin to sidebar"}
                >
                  {v.pinned ? <BookmarkCheck className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
                </button>
                <Button variant="secondary" onClick={() => applyView(v)}>
                  <Search className="h-3.5 w-3.5" /> Apply
                </Button>
                <button
                  type="button"
                  className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => removeView(v.id)}
                  aria-label={`Delete view ${v.name}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
