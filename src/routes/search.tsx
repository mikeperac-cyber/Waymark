import { useStore } from "@/lib/store";
import { openUrl } from "@/lib/platform";
import type { SearchResult, SearchScope, SearchSort } from "@/lib/types";
import { useDebounced } from "@/components/common";
import { useNavigate } from "@tanstack/react-router";
import { Search, X, Bookmark, ListChecks, StickyNote, Clock as ClockIcon, Wrench, Star, Download } from "lucide-react";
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
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={handleKey} placeholder="Search links, tasks, notes, reminders, tools…" className={cn(inputCls, "pl-9")} />
            {q && <button onClick={() => setQ("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /></button>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Select value={scope} onChange={setScope} options={[{ value: "all", label: "All types" }, { value: "links", label: "Links" }, { value: "tasks", label: "Tasks" }, { value: "notes", label: "Notes" }, { value: "reminders", label: "Reminders" }, { value: "tools", label: "Tools" }]} />
            <Select value={sort} onChange={setSort} options={[{ value: "relevance", label: "Relevance" }, { value: "date-desc", label: "Recently updated" }, { value: "date-asc", label: "Oldest" }, { value: "due-date-asc", label: "Due soon" }, { value: "favorited", label: "Favorited" }]} />
            <button className={btnPrimary} onClick={handleSearch}><Search className="h-3.5 w-3.5" />Search</button>
          </div>
        </div>
      </PageHeader>
      {results.length === 0 && q.trim().length > 0 && <EmptyState icon={<Search className="h-8 w-8 text-muted-foreground" />} title="No results" body={`No items found matching "${q.trim()}".`} />}
      {results.length > 0 && (
        <>
          <div className="flex items-center gap-2 text-xs text-muted-foreground"><Bookmark className="h-3.5 w-3.5" /><ListChecks className="h-3.5 w-3.5" /><StickyNote className="h-3.5 w-3.5" /><ClockIcon className="h-3.5 w-3.5" /><Wrench className="h-3.5 w-3.5" /><span className="ml-1">{results.length} result{results.length !== 1 ? "s" : ""}</span></div>
          <ul className="divide-y divide-border">{results.map((r) => <ResultRow key={r.id} result={r} />)}</ul>
        </>
      )}
      {results.length === 0 && q.trim().length === 0 && <EmptyState icon={<Search className="h-8 w-8 text-muted-foreground" />} title="Search Waymark" body="Search across all your links, tasks, notes, reminders, and tools." />}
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
    const to = result.type === "task" ? "/tasks" : result.type === "note" ? "/notes" : "/reminders";
    void navigate({ to });
  };
  return (
    <div
      className="flex cursor-pointer items-start gap-3 p-3 hover:bg-muted/50 transition-colors"
      onClick={open}
    >
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-signal-soft text-signal">
        {result.type === "link" && <Bookmark className="h-4 w-4" />}
        {result.type === "task" && <ListChecks className="h-4 w-4" />}
        {result.type === "note" && <StickyNote className="h-4 w-4" />}
        {result.type === "reminder" && <ClockIcon className="h-4 w-4" />}
        {result.type === "tool" && <Wrench className="h-4 w-4" />}
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-medium truncate text-sm">{result.title}</p>
        <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{result.excerpt}</p>
        {result.matchedFields.length > 0 && <div className="flex flex-wrap gap-1 mt-1">{result.matchedFields.slice(0,4).map((f) => <span key={f} className="text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded">{f}</span>)}</div>}
        {result.dueDate && <p className="text-[10px] text-muted-foreground font-mono mt-0.5">Due: {result.dueDate}</p>}
        {result.favorite && <p className="text-[10px] text-primary font-medium mt-0.5 flex items-center gap-1"><Star className="h-3 w-3" /> Favorited</p>}
        {result.pinned && <p className="text-[10px] text-primary font-medium mt-0.5 flex items-center gap-1"><Star className="h-3 w-3" /> Pinned</p>}
      </div>
    </div>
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
