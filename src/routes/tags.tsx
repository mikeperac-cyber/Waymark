import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Tags as TagsIcon, Pencil, Trash2, Check, X } from "lucide-react";
import { toast } from "sonner";
import { useStore, collectTags } from "@/lib/store";
import { PageHeader, Button, EmptyState, Toolbar, inputCls, ConfirmDialog, undoToast } from "@/components/common";
import { cn } from "@/lib/utils";

export function TagsPage() {
    const data = useStore((s) => s.data);
  const updateSettings = useStore((s) => s.updateSettings);
  const renameTag = useStore((s) => s.renameTag);
  const removeTag = useStore((s) => s.removeTag);
  const tags = useMemo(() => collectTags(data), [data]);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const selected = selectedTag ? selectedTag.toLowerCase() : "";

  const commitRename = (from: string) => {
    if (renameTag(from, draft)) undoToast(`Renamed to “${draft.trim()}”`, () => useStore.getState().undo());
    setEditing(null);
  };

  const commitRemove = (tag: string) => {
    if (removeTag(tag)) undoToast(`Removed “${tag}” everywhere`, () => useStore.getState().undo());
    setRemoving(null);
  };

  const q = query.toLowerCase();
  const visible = tags.filter((t) => !q || t.name.toLowerCase().includes(q));

  return (
    <>
      <PageHeader
        title="Tags"
        count={tags.length}
        description="Every label in the workspace, with where it is used. Rename or remove a tag once and it follows everywhere."
      />
      <Toolbar>
        <input
          aria-label="Search tags"
          className={cn(inputCls, "max-w-xs")}
          placeholder="Filter tags…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span className="ml-auto text-xs text-muted-foreground">
          {visible.length} of {tags.length} shown
        </span>
      </Toolbar>

      {!visible.length ? (
        <EmptyState
          icon={<TagsIcon />}
          title={tags.length ? "No tags match" : "No tags yet"}
          body={tags.length ? "" : "Add tags to links, tools, notes, and documents, and they will show up here."}
          hue="curate"
        />
      ) : (
        <div className="divide-y divide-border border-y border-border">
          {visible.map((t) => {
            const isEditing = editing === t.name;
            return (
              <div key={t.name} className="flex flex-wrap items-center gap-3 py-3 hover:bg-muted/30">
                <div className="min-w-0 flex-1 flex items-center gap-2">
                  <input
                    type="color"
                    aria-label={`Color for ${t.name}`}
                    value={data.settings.tagColors?.[t.name.toLowerCase()] ?? "#6366f1"}
                    onChange={(e) =>
                      updateSettings({
                        tagColors: { ...(data.settings.tagColors ?? {}), [t.name.toLowerCase()]: e.target.value },
                      })
                    }
                    className="h-6 w-6 cursor-pointer rounded border border-border bg-transparent"
                  />
                  {isEditing ? (
                    <div className="flex items-center gap-2">
                      <input
                        className={`${inputCls} max-w-xs`}
                        value={draft}
                        autoFocus
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitRename(t.name);
                          if (e.key === "Escape") setEditing(null);
                        }}
                      />
                      <Button variant="icon" title="Save rename" onClick={() => commitRename(t.name)}>
                        <Check size={14} />
                      </Button>
                      <Button variant="icon" title="Cancel" onClick={() => setEditing(null)}>
                        <X size={14} />
                      </Button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="font-medium hover:text-primary hover:underline"
                      onClick={() => setSelectedTag((current) => current === t.name ? null : t.name)}
                    >
                      {t.name}
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  {t.counts.link > 0 && (
                    <Link className="text-primary hover:underline" to="/links">
                      {t.counts.link} {t.counts.link === 1 ? "link" : "links"}
                    </Link>
                  )}
                  {t.counts.tool > 0 && (
                    <Link className="text-primary hover:underline" to="/tools">
                      {t.counts.tool} {t.counts.tool === 1 ? "tool" : "tools"}
                    </Link>
                  )}
                  {t.counts.note > 0 && (
                    <Link className="text-primary hover:underline" to="/notes">
                      {t.counts.note} {t.counts.note === 1 ? "note" : "notes"}
                    </Link>
                  )}
                  {t.counts.doc > 0 && (
                    <Link className="text-primary hover:underline" to="/docs">
                      {t.counts.doc} {t.counts.doc === 1 ? "document" : "documents"}
                    </Link>
                  )}
                </div>
                {!isEditing && (
                  <div className="flex items-center gap-1">
                    <Button
                      variant="icon"
                      title="Rename tag everywhere"
                      onClick={() => {
                        setEditing(t.name);
                        setDraft(t.name);
                      }}
                    >
                      <Pencil size={14} />
                    </Button>
                    <Button variant="icon" title="Remove tag everywhere" onClick={() => setRemoving(t.name)}>
                      <Trash2 size={14} />
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {selectedTag && (
        <section className="mt-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">Items tagged “{selectedTag}”</h2>
            <Button variant="ghost" onClick={() => setSelectedTag(null)}>Clear</Button>
          </div>
          <div className="grid items-start gap-5 md:grid-cols-2 xl:grid-cols-4">
            {([
              ["Links", data.links.filter((x) => !x.archivedAt && x.tags.some((tag) => tag.toLowerCase() === selected)).map((x) => x.title)],
              ["Tools", data.tools.filter((x) => !x.archivedAt && x.tags.some((tag) => tag.toLowerCase() === selected)).map((x) => x.name)],
              ["Notes", data.notes.filter((x) => !x.archivedAt && x.tags.some((tag) => tag.toLowerCase() === selected)).map((x) => x.title)],
              ["Documents", data.docs.filter((x) => !x.archivedAt && x.tags.some((tag) => tag.toLowerCase() === selected)).map((x) => x.title)],
            ] as const).map(([label, items]) => (
              <div key={label}>
                <h3 className="eyebrow mb-2">{label} · {items.length}</h3>
                {items.length ? (
                  <ul className="space-y-1 text-sm">
                    {items.map((item, i) => <li key={`${label}-${i}`} className="truncate">{item}</li>)}
                  </ul>
                ) : <p className="text-xs text-muted-foreground">No matching items</p>}
              </div>
            ))}
          </div>
        </section>
      )}

      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove tag “${removing}”?`}
        body="The tag will be removed from every link, tool, note, and document that uses it. You can undo this."
        confirmLabel="Remove tag"
        onConfirm={() => removing && commitRemove(removing)}
      />
    </>
  );
}
