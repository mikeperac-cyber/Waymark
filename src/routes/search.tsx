import { useStore, collectTags } from "@/lib/store";
import { openUrl } from "@/lib/platform";
import type { SearchResult, SearchScope, SearchSort } from "@/lib/types";
import { useDebounced } from "@/components/common";
import { useNavigate } from "@tanstack/react-router";
import { Search, X, Bookmark, ListChecks, StickyNote, Clock as ClockIcon, Wrench, Star, Download, FileText } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PageHeader, btnPrimary, inputCls, EmptyState, Select, Tag, undoToast } from "@/components/common";
import { cn } from "@/lib/utils";
import { recordRecentItem } from "@/lib/recent-items";
import { parseSearchQuery } from "@/lib/search";

export function SearchPage() {
  // Seed from the stored query so a saved view (including one pinned in the
  // sidebar) lands on the search page already filtered.
  const initialQuery = useStore.getState().searchQuery;
  const [q, setQ] = useState(initialQuery.q);
  const [scope, setScope] = useState<SearchScope>(initialQuery.scope);
  const [sort, setSort] = useState<SearchSort>(initialQuery.sort);
  const [tagFilter, setTagFilter] = useState(initialQuery.tags[0] ?? "");
  const [sectionFilter, setSectionFilter] = useState("");
  const [groupBy, setGroupBy] = useState<"type" | "section" | "tag" | "due">("type");
  const [recent, setRecent] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("waymark-recent-searches") ?? "[]"); } catch { return []; }
  });
  const [selected, setSelected] = useState(0);
  const pushedRef = useRef<string | null>(null);
  const setSearchQuery = useStore((s) => s.setSearchQuery);
  const storeQuery = useStore((s) => s.searchQuery);
  const runSearch = useStore((s) => s.runSearch);
  const searchResults = useStore((s) => s.searchResults);
  const tags = collectTags(useStore((s) => s.data));
  const debounced = useDebounced(q, 150);

  useEffect(() => {
    const next = { q: debounced.trim(), scope, sort, tags: tagFilter ? [tagFilter] : [], limit: 50, offset: 0 };
    pushedRef.current = JSON.stringify([next.q, next.scope, next.sort, tagFilter]);
    setSearchQuery(next);
    runSearch();
    setSelected(0);
  }, [debounced, scope, sort, tagFilter, setSearchQuery, runSearch]);

  // A pinned view can change the stored query while this page is already
  // mounted (the /search route does not remount), so adopt queries written
  // from elsewhere. Writes made by this page above are recorded in
  // `pushedRef` and ignored, which keeps this from clobbering the input.
  useEffect(() => {
    const storeKey = JSON.stringify([
      storeQuery.q,
      storeQuery.scope,
      storeQuery.sort,
      storeQuery.tags[0] ?? "",
    ]);
    if (storeKey === pushedRef.current) return;
    setQ(storeQuery.q);
    setScope(storeQuery.scope);
    setSort(storeQuery.sort);
    setTagFilter(storeQuery.tags[0] ?? "");
  }, [storeQuery]);

  const handleSearch = () => {
    const term = q.trim();
    setSearchQuery({ q: term, scope, sort, tags: tagFilter ? [tagFilter] : [], limit: 50, offset: 0 });
    runSearch();
    if (term) {
      setRecent((prev) => {
        const next = [term, ...prev.filter((x) => x !== term)].slice(0, 8);
        localStorage.setItem("waymark-recent-searches", JSON.stringify(next));
        return next;
      });
    }
  };

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setSelected((s) => Math.min(searchResults.length - 1, s + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSelected((s) => Math.max(0, s - 1)); }
    else if (e.key === "Enter") { handleSearch(); }
  };
  const results = searchResults;

  // Group results by type so mixed searches stay scannable.
  const filteredResults = useMemo(() => {
    if (!sectionFilter) return results;
    return results.filter((r) => TYPE_SECTION[r.type] === sectionFilter);
  }, [results, sectionFilter]);

  const grouped = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const weekAhead = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const groups =
      groupBy === "section"
        ? (["capture", "plan", "write"] as const).map((s) => ({
            key: s,
            label: s.charAt(0).toUpperCase() + s.slice(1),
            icon: <span className="h-1.5 w-1.5 rounded-full" style={{ background: `var(--section-${s})` }} aria-hidden="true" />,
          }))
        : groupBy === "tag"
          ? Array.from(new Set(filteredResults.map((r) => (r.tags?.length ? r.tags[0]! : "Untagged")))).map((t) => ({
              key: t,
              label: t,
              icon: <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground" />,
            }))
          : groupBy === "due"
            ? (["Overdue", "Today", "This week", "Later", "No date"] as const).map((s) => ({
                key: s,
                label: s,
                icon: <ClockIcon className="h-3 w-3" />,
              }))
            : (["link", "task", "note", "reminder", "tool", "doc"] as const).map((t) => ({
                key: t,
                label: TYPE_META[t].label,
                icon: TYPE_META[t].icon,
              }));
    const keyOf = (r: SearchResult) => {
      if (groupBy === "section") return TYPE_SECTION[r.type];
      if (groupBy === "tag") return r.tags?.[0] ?? "Untagged";
      if (groupBy === "due") {
        if (!r.dueDate) return "No date";
        if (r.dueDate < todayStr) return "Overdue";
        if (r.dueDate === todayStr) return "Today";
        if (r.dueDate <= weekAhead) return "This week";
        return "Later";
      }
      return r.type;
    };
    const buckets = new Map<string, SearchResult[]>();
    for (const r of filteredResults) {
      const k = keyOf(r);
      const list = buckets.get(k) ?? [];
      list.push(r);
      buckets.set(k, list);
    }
    return groups
      .filter((g) => buckets.has(g.key))
      .map((g) => ({
        id: `${groupBy}:${g.key}`,
        label: g.label,
        icon: g.icon,
        items: buckets.get(g.key)!,
      }));
  }, [filteredResults, groupBy]);

  const highlight = (text: string) => {
    const term = parseSearchQuery(q).text;
    if (!term) return text;
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const parts = text.split(new RegExp(`(${escaped})`, "gi"));
    return parts.map((part, i) =>
      part.toLowerCase() === term.toLowerCase() ? <mark key={i} className="rounded bg-warning-soft px-0.5 text-foreground">{part}</mark> : part,
    );
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Search"
        description="One query across links, tasks, notes, reminders, tools, and documents. Arrow keys move, Enter opens."
        actions={
          <div className="flex gap-2"><ExportButton /></div>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input aria-label="Search Waymark" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={handleKey} title="Use tag:work, type:task, &quot;exact phrase&quot;, or -exclude" placeholder="Search everything… try tag:work or type:task" className={cn(inputCls, "pl-9 pr-9")} />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /></button>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Select className="w-auto" value={scope} onChange={setScope} options={[{ value: "all", label: "All types" }, { value: "links", label: "Links" }, { value: "tasks", label: "Tasks" }, { value: "notes", label: "Notes" }, { value: "reminders", label: "Reminders" }, { value: "tools", label: "Tools" }, { value: "docs", label: "Documents" }]} />
            <Select className="w-auto" value={tagFilter} onChange={setTagFilter} options={[{ value: "", label: "All tags" }, ...tags.map((t) => ({ value: t.name, label: t.name }))]} />
            <Select className="w-auto" value={sectionFilter} onChange={setSectionFilter} options={[{ value: "", label: "All sections" }, { value: "capture", label: "Capture" }, { value: "plan", label: "Plan" }, { value: "write", label: "Write" }]} />
            <Select className="w-auto" value={groupBy} onChange={setGroupBy} options={[{ value: "type", label: "Group by type" }, { value: "section", label: "Group by section" }, { value: "tag", label: "Group by tag" }, { value: "due", label: "Group by due date" }]} />
            <Select className="w-auto" value={sort} onChange={setSort} options={[{ value: "relevance", label: "Relevance" }, { value: "date-desc", label: "Recently updated" }, { value: "date-asc", label: "Oldest" }, { value: "due-date-asc", label: "Due soon" }, { value: "favorited", label: "Favorited" }]} />
            <button className={btnPrimary} onClick={handleSearch}><Search className="h-3.5 w-3.5" />Search</button>
          </div>
        </div>
      </PageHeader>
      {results.length === 0 && q.trim().length > 0 && <EmptyState icon={<Search className="h-8 w-8 text-muted-foreground" />} title="No results" body={`No items found matching "${q.trim()}".`} hue="curate" />}
      {results.length > 0 && filteredResults.length === 0 && (
        <p className="text-sm text-muted-foreground">No results in this section.</p>
      )}
      {filteredResults.length > 0 && (
        <>
          <p className="text-xs text-muted-foreground">{filteredResults.length} result{filteredResults.length !== 1 ? "s" : ""}</p>
          <div className="space-y-4">{grouped.map((g) => (
            <section key={g.id}>
              <h2 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.icon}<span>{g.label}</span><span className="rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10px] normal-case">{g.items.length}</span></h2>
              <ul className="divide-y divide-border">{g.items.map((r) => <ResultRow key={r.id} result={r} active={results[selected] === r} highlight={highlight} />)}</ul>
            </section>
          ))}</div>
        </>
      )}
      {q.trim().length === 0 && recent.length > 0 && (
        <div className="rounded-lg border border-border p-3">
          <p className="mb-2 text-xs font-medium text-muted-foreground">Recent searches</p>
          <div className="flex flex-wrap gap-2">
            {recent.map((r) => (
              <button key={r} className="rounded-full border border-border px-2 py-1 text-xs hover:bg-muted" onClick={() => setQ(r)}>{r}</button>
            ))}
          </div>
        </div>
      )}
      {results.length === 0 && q.trim().length === 0 && <EmptyState icon={<Search className="h-8 w-8 text-muted-foreground" />} title="Search Waymark" body="Search across your links, tasks, notes, reminders, tools, and documents." hue="curate" />}
    </div>
  );
}

function ResultRow({ result, active, highlight }: { result: SearchResult; active?: boolean; highlight?: (text: string) => React.ReactNode }) {
  const navigate = useNavigate();
  const open = () => {
    recordRecentItem(result.type, result.id, result.title);
    if (result.type === "link") {
      const link = useStore.getState().data.links.find((l) => l.id === result.id);
      if (link) {
        useStore.getState().updateLink(link.id, { visits: link.visits + 1, lastVisitedAt: new Date().toISOString() });
        openUrl(link.url);
      }
      return;
    }
    if (result.type === "tool") {
      void navigate({ to: "/tools/$toolId", params: { toolId: result.id } });
      return;
    }
    if (result.type === "doc") {
      void navigate({ to: "/docs" });
      return;
    }
    const to = result.type === "task" ? "/tasks" : result.type === "note" ? "/notes" : "/reminders";
    void navigate({ to });
  };
  return (
    <li className="list-none flex items-start gap-2">
      <button
        type="button"
        className={cn("group flex min-w-0 flex-1 items-start gap-3 p-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", active && "bg-muted/60")}
        onClick={open}
      >
      <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: `var(--section-${TYPE_SECTION[result.type]})` }} aria-hidden="true" />
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-signal-soft text-signal">{TYPE_META[result.type].icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium group-hover:text-primary">{highlight ? highlight(result.title) : result.title}</span>
        <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{highlight ? highlight(result.excerpt) : result.excerpt}</span>
        {result.matchedFields.length > 0 && <span className="mt-1 flex flex-wrap gap-1">{result.matchedFields.slice(0,4).map((f) => <span key={f} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">{f}</span>)}</span>}
        {result.tags?.length > 0 && <span className="mt-1 flex flex-wrap gap-1">{result.tags.map((t) => <Tag key={t}>{t}</Tag>)}</span>}
        {result.dueDate && <span className="mt-0.5 block font-mono text-[10px] text-muted-foreground">Due: {result.dueDate}</span>}
        {result.favorite && <span className="mt-0.5 flex items-center gap-1 text-[10px] font-medium text-primary"><Star className="h-3 w-3" /> Favorited</span>}
        {result.pinned && <span className="mt-0.5 flex items-center gap-1 text-[10px] font-medium text-primary"><Star className="h-3 w-3" /> Pinned</span>}
      </span>
      </button>
      <div className="flex shrink-0 flex-col gap-1 pt-3">
        <button type="button" className="text-[10px] text-muted-foreground hover:text-destructive" onClick={() => { useStore.getState().archiveItem(result.type, result.id); undoToast("Archived item", () => useStore.getState().undo()); useStore.getState().runSearch(); }}>Archive</button>
      </div>
    </li>
  );
}

const TYPE_SECTION: Record<SearchResult["type"], "capture" | "plan" | "write"> = {
  link: "capture",
  tool: "capture",
  task: "plan",
  reminder: "plan",
  note: "write",
  doc: "write",
};

const TYPE_META: Record<SearchResult["type"], { label: string; icon: ReactNode }> = {
  link: { label: "Links", icon: <Bookmark className="h-3.5 w-3.5" /> },
  task: { label: "Tasks", icon: <ListChecks className="h-3.5 w-3.5" /> },
  note: { label: "Notes", icon: <StickyNote className="h-3.5 w-3.5" /> },
  reminder: { label: "Reminders", icon: <ClockIcon className="h-3.5 w-3.5" /> },
  tool: { label: "Tools", icon: <Wrench className="h-3.5 w-3.5" /> },
  doc: { label: "Documents", icon: <FileText className="h-3.5 w-3.5" /> },
};

function ExportButton() {
  const exportWorkspace = useStore((s) => s.exportWorkspace);
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<"json" | "csv" | "md">("json");
  return (
    <>
      <button className={btnPrimary} onClick={() => setOpen(true)}><Download className="h-4 w-4" />Export</button>
      {open && (
        <div className="fixed inset-0 z-[9998] flex items-center justify-center bg-ink/40" onClick={() => setOpen(false)}>
          <div className="relative z-50 w-[90vw] max-w-sm rounded-xl border border-border bg-card p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold">Export Data</h3>
              <button onClick={() => setOpen(false)} className="rounded-md p-1 text-muted-foreground hover:bg-muted"><X className="h-4 w-4" /></button>
            </div>
            <p className="text-xs text-muted-foreground mb-4">Choose a format to export all workspace data.</p>
            <div className="grid grid-cols-3 gap-2">
              {(["json","csv","md"] as const).map((f) => (
                <button key={f} className={cn("rounded-lg border px-3 py-2 text-left text-sm", format === f ? "border-primary bg-signal-soft" : "border-border")}
                  onClick={() => { setFormat(f); exportWorkspace(f); setOpen(false); }}>
                  <div className="font-mono text-xs mb-1">{f.toUpperCase()}</div>
                  <div className="text-xs text-muted-foreground">{f === "json" ? "Full backup" : f === "csv" ? "Spreadsheet" : "Markdown"}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
