import { cn } from "@/lib/utils";
import { useMemo, useState } from "react";
import { Archive, RotateCcw, Trash2 } from "lucide-react";
import { useStore } from "@/lib/store";
import type { ItemType } from "@/lib/types";
import { COLLECTION, ITEM_LABEL } from "@/lib/types";
import { PageHeader, Button, EmptyState, Toolbar, ConfirmDialog, inputCls, useDebounced } from "@/components/common";
import { AIBatchDialog } from "@/components/ai/ai-batch";
import type { BatchItem } from "@/lib/ai/batch";

export function ArchivePage() {
  const data = useStore((s) => s.data);
  const restoreItem = useStore((s) => s.restoreItem);
  const deleteItem = useStore((s) => s.deleteItem);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounced(query);
  const [deleting, setDeleting] = useState<{ type: ItemType; id: string; title: string } | null>(
    null,
  );
  const [batchOpen, setBatchOpen] = useState(false);

  const items = useMemo(() => {
    const q = debouncedQuery.toLowerCase();
    return (Object.keys(COLLECTION) as ItemType[])
      .flatMap((type) =>
        data[COLLECTION[type]]
          .filter((x) => x.archivedAt)
          .map((x) => ({
            type,
            id: x.id,
            title: "name" in x ? x.name : x.title,
            archivedAt: x.archivedAt ?? "",
          })),
      )
      .filter(
        (x) =>
          (filter === "all" || filter === x.type) && (!q || x.title.toLowerCase().includes(q)),
      )
      .sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
  }, [data, filter, debouncedQuery]);

  const batchItems: BatchItem[] = items.map((x) => {
    const raw = (data[COLLECTION[x.type]] as { id: string }[]).find((entry) => entry.id === x.id) as
      | { body?: string; details?: string; description?: string; message?: string; preview?: string }
      | undefined;
    return {
      type: x.type,
      title: x.title,
      text: raw?.body || raw?.details || raw?.description || raw?.message || raw?.preview || "",
    };
  });

  return (
    <>
      <PageHeader
        title="Archive"
        count={items.length}
        description="Everything you have put away, newest first. Restore it to its collection or delete it for good."
      />
      <Toolbar>
        <input
          aria-label="Search archive"
          className={cn(inputCls, "max-w-xs")}
          placeholder="Search archive…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button
          variant="secondary"
          onClick={() => setBatchOpen(true)}
          disabled={!items.length}
          title="Review what is worth keeping, without deleting anything"
        >
          AI: worth keeping?
        </Button>
        <select
          aria-label="Archive type"
          className={cn(inputCls, "w-auto")}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">All types</option>
          {(Object.keys(ITEM_LABEL) as ItemType[]).map((t) => (
            <option key={t} value={t}>
              {ITEM_LABEL[t].many}
            </option>
          ))}
        </select>
      </Toolbar>
      {!items.length && <EmptyState icon={<Archive />} title="Archive is empty" body="" hue="system" />}
      {items.map((x) => (
        <div key={`${x.type}:${x.id}`} className="flex items-center gap-3 border-b border-border px-1 py-3 transition-colors hover:bg-muted/30">
          <div className="min-w-0 flex-1">
            <p className="break-words font-medium">{x.title}</p>
            <p className="text-xs text-muted-foreground">
              {ITEM_LABEL[x.type].one} · {new Date(x.archivedAt).toLocaleDateString()}
            </p>
          </div>
          <Button title="Restore item" onClick={() => restoreItem(x.type, x.id)}>
            <RotateCcw size={14} />
            Restore
          </Button>
          <Button variant="icon" title="Delete forever" onClick={() => setDeleting(x)}>
            <Trash2 size={14} />
          </Button>
        </div>
      ))}
      <AIBatchDialog
        open={batchOpen}
        onOpenChange={setBatchOpen}
        title="Archive review"
        modes={["keep", "summarize"]}
        defaultMode="keep"
        items={batchItems}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete permanently?"
        body={deleting?.title ?? ""}
        confirmLabel="Delete forever"
        onConfirm={() => {
          if (deleting) deleteItem(deleting.type, deleting.id);
          setDeleting(null);
        }}
      />
    </>
  );
}
