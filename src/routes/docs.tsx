import { useMemo, useState } from "react";
import { FileText, Plus, Table2, Archive, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import type { Doc } from "@/lib/types";
import { PageHeader, Button, EmptyState, inputCls, Tag, useDebounced } from "@/components/common";
import { DocDialog } from "@/components/dialogs";
import { MarkdownPreview } from "@/components/markdown-preview";
import { bridge } from "@/lib/platform";
import { BulkEditBar, SelectAll } from "@/components/bulk-edit-bar";
import { RelatedItems } from "@/components/related-items";

export function DocsPage() {
  const data = useStore((s) => s.data);
  const archiveItem = useStore((s) => s.archiveItem);
  const desktop = bridge();
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounced(query);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Doc | null>(null);
  const [docKind, setDocKind] = useState<"doc" | "table">("doc");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const docs = useMemo(() => {
    const q = debouncedQuery.toLowerCase();
    return data.docs
      .filter((d) => {
        if (d.archivedAt) return false;
        if (!q) return true;
        const tableText = d.tables
          .flatMap((table) => [table.name, ...table.headers, ...table.rows.flat()])
          .join(" ");
        return [d.title, d.body, d.tags.join(" "), d.attachments.map((a) => a.originalName).join(" "), tableText]
          .join(" ")
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [data.docs, debouncedQuery]);

  return (
    <>
      <PageHeader
        title="Documents"
        count={docs.length}
        actions={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setEditing(null);
                setDocKind("table");
                setOpen(true);
              }}
            >
              <Table2 size={16} />
              New table
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setEditing(null);
                setDocKind("doc");
                setOpen(true);
              }}
            >
              <Plus size={16} />
              New document
            </Button>
          </div>
        }
      />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <input
          aria-label="Search documents"
          className={`${inputCls} max-w-sm`}
          placeholder="Search documents…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <SelectAll ids={docs.map((d) => d.id)} selected={selected} onChange={setSelected} />
      </div>
      <BulkEditBar type="doc" ids={[...selected]} onClear={() => setSelected(new Set())} />
      {!docs.length && (
        <EmptyState
          icon={<FileText />}
          title={query.trim() ? "No matching documents" : "No documents yet"}
          body={
            query.trim()
              ? `Nothing matches “${query.trim()}”.`
              : "Keep reference notes, file links, and simple tables together in your workspace."
          }
        />
      )}
      <div className="grid gap-4 md:grid-cols-3">
        {docs.map((d) => (
          <article key={d.id} className="surface surface-interactive p-4 transition-colors">
            <div className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 shrink-0 accent-[var(--signal)]"
                aria-label={`Select ${d.title}`}
                checked={selected.has(d.id)}
                onChange={(event) => {
                  const next = new Set(selected);
                  if (event.target.checked) next.add(d.id);
                  else next.delete(d.id);
                  setSelected(next);
                }}
              />
              <Button
                variant="ghost"
                className="min-w-0 flex-1 p-0 text-left text-foreground"
                onClick={() => {
                  setEditing(d);
                  setOpen(true);
                }}
              >
                {d.title}
              </Button>
              <Button
                variant="icon"
                title="Archive document"
                onClick={() => archiveItem("doc", d.id)}
              >
                <Archive size={14} />
              </Button>
            </div>
            {d.tables.length > 0 && (
              <div className="mb-3 flex items-center gap-1 rounded-md border border-border bg-muted/30 px-2 py-1 text-xs text-muted-foreground">
                <Table2 size={12} />
                {`${d.tables[0]!.rows.length} × ${d.tables[0]!.headers.length} table`}
              </div>
            )}
            {d.body && (
              <div className="my-3 line-clamp-4 break-words text-sm text-muted-foreground">
                {/^#|[*_`\[]/.test(d.body) ? (
                  <MarkdownPreview body={d.body} className="line-clamp-4 [&_*]:line-clamp-1" />
                ) : (
                  <p className="whitespace-pre-wrap">{d.body}</p>
                )}
              </div>
            )}
            {d.attachments.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-1 text-xs text-muted-foreground" aria-label="Attached files">
                {d.attachments.map((a) => (
                  <Button
                    key={a.id}
                    type="button"
                    variant="ghost"
                    className="max-w-full justify-start gap-1.5 border border-border px-2 py-1 text-xs"
                    title={`Open ${a.originalName}`}
                    aria-label={`Open attached file ${a.originalName}`}
                    disabled={!desktop?.openDocument}
                    onClick={async () => {
                      try {
                        const opened = await desktop?.openDocument?.(a.path);
                        if (!opened) toast.error(`Could not open ${a.originalName}.`);
                      } catch {
                        toast.error(`Could not open ${a.originalName}.`);
                      }
                    }}
                  >
                    <ExternalLink size={12} className="shrink-0" />
                    <span className="truncate">{a.originalName}</span>
                  </Button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-1">
              {d.tags.map((t) => (
                <Tag key={t}>{t}</Tag>
              ))}
            </div>
            <RelatedItems type="doc" id={d.id} tags={d.tags} />
          </article>
        ))}
      </div>
      <DocDialog open={open} onOpenChange={setOpen} doc={editing} defaultKind={docKind} />
    </>
  );
}
