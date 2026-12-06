import { useMemo, useState } from "react";
import { StickyNote, Plus, Pin, Archive } from "lucide-react";
import { useStore } from "@/lib/store";
import type { Note } from "@/lib/types";
import { PageHeader, Button, EmptyState, Toolbar, inputCls, Tag, useDebounced, undoToast } from "@/components/common";
import { NoteDialog } from "@/components/dialogs";
import { AIBatchDialog } from "@/components/ai/ai-batch";
import { BulkEditBar, SelectAll } from "@/components/bulk-edit-bar";
import { RelatedItems } from "@/components/related-items";
import { PeekButton } from "@/components/item-peek";
import { relativeTime } from "@/lib/dates";
import { cn } from "@/lib/utils";

export function NotesPage() {
  const data = useStore((s) => s.data);
  const updateNote = useStore((s) => s.updateNote);
  const archiveItem = useStore((s) => s.archiveItem);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounced(query);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Note | null>(null);
  const [showGraph, setShowGraph] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchOpen, setBatchOpen] = useState(false);

  const notes = useMemo(() => {
    const q = debouncedQuery.toLowerCase();
    return data.notes
      .filter(
        (n) =>
          !n.archivedAt &&
          (!q || `${n.title} ${n.body} ${n.tags.join(" ")}`.toLowerCase().includes(q)),
      )
      .sort(
        (a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt),
      );
  }, [data.notes, debouncedQuery]);

  return (
    <>
      <PageHeader
        title="Notes"
        count={notes.length}
        description="Plain-text notes you can pin, tag, and cross-link with [[note titles]]. The newest and pinned notes come first."
        actions={
          <Button
            variant="primary"
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <Plus size={16} />
            New note
          </Button>
        }
      />
      <Toolbar>
        <input
          aria-label="Search notes"
          className={cn(inputCls, "max-w-xs")}
          placeholder="Search notes…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button variant="secondary" onClick={() => setShowGraph((v) => !v)} aria-pressed={showGraph}>
          {showGraph ? "Hide graph" : "Show graph"}
        </Button>
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => setBatchOpen(true)}
            disabled={selected.size < 2}
            title={selected.size < 2 ? "Select two or more notes first" : "Combine or summarize the selected notes"}
          >
            AI: selected notes
          </Button>
          <SelectAll ids={notes.map((n) => n.id)} selected={selected} onChange={setSelected} />
        </div>
      </Toolbar>
      <BulkEditBar type="note" ids={[...selected]} onClear={() => setSelected(new Set())} />
      {showGraph && notes.length > 0 && (
        <div className="mb-4 overflow-auto rounded-xl border border-border bg-card p-2">
          <svg width={Math.max(300, notes.length * 40)} height={240}>
            {notes.map((n, i) => {
              const angle = (i / notes.length) * Math.PI * 2;
              const x = 120 + Math.cos(angle) * 90;
              const y = 120 + Math.sin(angle) * 90;
              const linked = notes.filter((o) => o.body.includes(`[[${n.title}]]`));
              return (
                <g key={n.id}>
                  {linked.map((o) => {
                    const j = notes.indexOf(o);
                    const a2 = (j / notes.length) * Math.PI * 2;
                    return <line key={o.id} x1={x} y1={y} x2={120 + Math.cos(a2) * 90} y2={120 + Math.sin(a2) * 90} className="stroke-slate-400" strokeWidth={1} />;
                  })}
                  <circle cx={x} cy={y} r={6} className="fill-primary" />
                  <text x={x + 8} y={y + 3} className="fill-foreground text-[9px]">{n.title.slice(0, 12)}</text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
      {!notes.length && <EmptyState icon={<StickyNote />} title="No notes here" body="" hue="write" />}
      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {notes.map((n) => (
          <article id={n.id} key={n.id} className="surface surface-interactive flex flex-col p-4">
            <div className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 shrink-0 accent-[var(--signal)]"
                aria-label={`Select ${n.title}`}
                checked={selected.has(n.id)}
                onChange={(event) => {
                  const next = new Set(selected);
                  if (event.target.checked) next.add(n.id);
                  else next.delete(n.id);
                  setSelected(next);
                }}
              />
              <button
                type="button"
                className="min-w-0 flex-1 truncate text-left font-display text-base font-semibold leading-snug tracking-[-0.01em] hover:text-primary"
                onClick={() => {
                  setEditing(n);
                  setOpen(true);
                }}
              >
                {n.title}
              </button>
              <Button
                variant="icon"
                title={n.pinned ? "Unpin note" : "Pin note"}
                onClick={() => updateNote(n.id, { pinned: !n.pinned })}
              >
                <Pin size={14} className={n.pinned ? "text-primary" : ""} />
              </Button>
              <PeekButton type="note" id={n.id} />
              <Button
                variant="icon"
                title="Archive note"
                onClick={() => { archiveItem("note", n.id); undoToast("Archived note", () => useStore.getState().undo()); }}
              >
                <Archive size={14} />
              </Button>
            </div>
            <p className="mt-2 line-clamp-5 whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">
              {n.body || "Empty note"}
            </p>
            <div className="flex flex-wrap gap-1">
              {n.tags.map((t) => (
                <Tag key={t}>{t}</Tag>
              ))}
            </div>
            <RelatedItems type="note" id={n.id} tags={n.tags} />
            {(() => {
              const backlinks = data.notes.filter(
                (o) => o.id !== n.id && !o.archivedAt && o.body.includes(`[[${n.title}]]`),
              );
              if (!backlinks.length) return null;
              return (
                <div className="mt-2 border-t border-border pt-2">
                  <p className="text-[11px] font-medium text-muted-foreground">Backlinks</p>
                  <ul className="mt-1 space-y-0.5">
                    {backlinks.map((b) => (
                      <li key={b.id}>
                        <button
                          className="text-xs text-primary hover:underline"
                          onClick={() => { setEditing(b); setOpen(true); }}
                        >
                          {b.title}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })()}
            <div className="mt-auto flex items-center justify-between gap-2 pt-3 text-[11px] text-muted-foreground">
              <span>{n.tags.length ? `${n.tags.length} tag${n.tags.length === 1 ? "" : "s"}` : "No tags"}</span>
              <span className="tabular">Updated {relativeTime(n.updatedAt)}</span>
            </div>
          </article>
        ))}
      </div>
      <NoteDialog open={open} onOpenChange={setOpen} note={editing} />
      <AIBatchDialog
        open={batchOpen}
        onOpenChange={setBatchOpen}
        title={`${selected.size} selected notes`}
        modes={["combine", "summarize"]}
        defaultMode="combine"
        items={notes
          .filter((n) => selected.has(n.id))
          .map((n) => ({ type: "note" as const, title: n.title, text: n.body }))}
        onSaved={() => setSelected(new Set())}
      />
    </>
  );
}
