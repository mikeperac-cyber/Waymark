import { useStore } from "@/lib/store";
import { openUrl } from "@/lib/platform";
import type { SearchResult, SearchScope, SearchSort } from "@/lib/types";
import { useDebounced } from "@/components/common";
import { useNavigate } from "@tanstack/react-router";
import { Search, X, Bookmark, ListChecks, StickyNote, Clock as ClockIcon, Wrench, Star, Download, FileText } from "lucide-react";
import { useEffect, useState } from "react";
import { PageHeader, btnPrimary, inputCls, EmptyState, Select } from "@/components/common";
import { cn } from "@/lib/utils";

export function SearchPage() {
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [sort, setSort] = useState<SearchSort>("relevance");
  const setSearchQuery = useStore((s) => s.setSearchQuery);
  const runSearch = useStore((s) => s.runSearch);
  const searchResults = useStore((s) => s.searchResults);
  const debounced = useDebounced(q, 150);

  useEffect(() => {
    setSearchQuery({ q: debounced.trim(), scope, sort, limit: 50, offset: 0 });
    runSearch();
  }, [debounced, scope, sort, setSearchQuery, runSearch]);

  const handleSearch = () => {
    setSearchQuery({ q: q.trim(), scope, sort, limit: 50, offset: 0 });
    runSearch();
  };

  const handleKey = (e: React.KeyboardEvent) => { if (e.key === "Enter") handleSearch(); };
  const results = searchResults;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Search"
        actions={
          <div className="flex gap-2"><ExportButton /></div>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input aria-label="Search Waymark" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={handleKey} placeholder="Search links, tasks, notes, reminders, tools, and documents…" className={cn(inputCls, "pl-9 pr-9")} />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /></button>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Select value={scope} onChange={setScope} options={[{ value: "all", label: "All types" }, { value: "links", label: "Links" }, { value: "tasks", label: "Tasks" }, { value: "notes", label: "Notes" }, { value: "reminders", label: "Reminders" }, { value: "tools", label: "Tools" }, { value: "docs", label: "Documents" }]} />
            <Select value={sort} onChange={setSort} options={[{ value: "relevance", label: "Relevance" }, { value: "date-desc", label: "Recently updated" }, { value: "date-asc", label: "Oldest" }, { value: "due-date-asc", label: "Due soon" }, { value: "favorited", label: "Favorited" }]} />
            <button className={btnPrimary} onClick={handleSearch}><Search className="h-3.5 w-3.5" />Search</button>
          </div>
        </div>
      </PageHeader>
      {results.length === 0 && q.trim().length > 0 && <EmptyState icon={<Search className="h-8 w-8 text-muted-foreground" />} title="No results" body={`No items found matching "${q.trim()}".`} />}
      {results.length > 0 && (
        <>
          <div className="flex items-center gap-2 text-xs text-muted-foreground"><Bookmark className="h-3.5 w-3.5" /><ListChecks className="h-3.5 w-3.5" /><StickyNote className="h-3.5 w-3.5" /><ClockIcon className="h-3.5 w-3.5" /><Wrench className="h-3.5 w-3.5" /><FileText className="h-3.5 w-3.5" /><span className="ml-1">{results.length} result{results.length !== 1 ? "s" : ""}</span></div>
          <ul className="divide-y divide-border">{results.map((r) => <ResultRow key={r.id} result={r} />)}</ul>
        </>
      )}
      {results.length === 0 && q.trim().length === 0 && <EmptyState icon={<Search className="h-8 w-8 text-muted-foreground" />} title="Search Waymark" body="Search across your links, tasks, notes, reminders, tools, and documents." />}
    </div>
  );
}

function ResultRow({ result }: { result: SearchResult }) {
  const navigate = useNavigate();
  const open = () => {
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
    <li className="list-none">
      <button
        type="button"
        className="group flex w-full items-start gap-3 p-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        onClick={open}
      >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-signal-soft text-signal">
        {result.type === "link" && <Bookmark className="h-4 w-4" />}
        {result.type === "task" && <ListChecks className="h-4 w-4" />}
        {result.type === "note" && <StickyNote className="h-4 w-4" />}
        {result.type === "reminder" && <ClockIcon className="h-4 w-4" />}
        {result.type === "tool" && <Wrench className="h-4 w-4" />}
        {result.type === "doc" && <FileText className="h-4 w-4" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium group-hover:text-primary">{result.title}</span>
        <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{result.excerpt}</span>
        {result.matchedFields.length > 0 && <span className="mt-1 flex flex-wrap gap-1">{result.matchedFields.slice(0,4).map((f) => <span key={f} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">{f}</span>)}</span>}
        {result.dueDate && <span className="mt-0.5 block font-mono text-[10px] text-muted-foreground">Due: {result.dueDate}</span>}
        {result.favorite && <span className="mt-0.5 flex items-center gap-1 text-[10px] font-medium text-primary"><Star className="h-3 w-3" /> Favorited</span>}
        {result.pinned && <span className="mt-0.5 flex items-center gap-1 text-[10px] font-medium text-primary"><Star className="h-3 w-3" /> Pinned</span>}
      </span>
      </button>
    </li>
  );
}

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
