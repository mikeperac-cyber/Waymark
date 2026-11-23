import { useState } from "react";
import { Archive, Tag as TagIcon, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import type { ItemType } from "@/lib/types";
import { ConfirmDialog, btnGhost } from "./common";
import { cn } from "@/lib/utils";

/** Shared multi-select bar for collections that do not need a bespoke workflow. */
export function BulkEditBar({
  type,
  ids,
  onClear,
  className,
}: {
  type: ItemType;
  ids: string[];
  onClear: () => void;
  className?: string;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (!ids.length) return null;

  const promptTag = (mode: "add" | "remove") => {
    const tag = window.prompt(mode === "add" ? "Tag to add:" : "Tag to remove:");
    if (!tag?.trim()) return;
    useStore.getState().bulkTagItems(type, ids, mode === "add" ? tag.trim() : undefined, mode === "remove" ? tag.trim() : undefined);
    onClear();
    toast.success(mode === "add" ? "Tag added" : "Tag removed");
  };

  return (
    <div className={cn("surface mb-3 flex flex-wrap items-center gap-2 px-3 py-2", className)}>
      <span className="text-sm font-medium">{ids.length} selected</span>
      <button className={btnGhost} onClick={() => promptTag("add")}>
        <TagIcon className="h-4 w-4" /> Add tag
      </button>
      <button className={btnGhost} onClick={() => promptTag("remove")}>
        <TagIcon className="h-4 w-4" /> Remove tag
      </button>
      <button
        className={btnGhost}
        onClick={() => {
          useStore.getState().archiveItems(type, ids);
          onClear();
          toast.success("Archived");
        }}
      >
        <Archive className="h-4 w-4" /> Archive
      </button>
      <button className={cn(btnGhost, "text-destructive hover:text-destructive")} onClick={() => setConfirmDelete(true)}>
        <Trash2 className="h-4 w-4" /> Delete
      </button>
      <button className={btnGhost} onClick={onClear}>
        <X className="h-4 w-4" /> Clear
      </button>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${ids.length} item${ids.length === 1 ? "" : "s"}?`}
        body="This permanently removes the selected items. You can undo right after, or archive them instead."
        confirmLabel="Delete"
        onConfirm={() => {
          useStore.getState().removeItems(type, ids);
          onClear();
          toast.success("Deleted");
        }}
      />
    </div>
  );
}

/** Shared “select all” affordance for a filtered collection. */
export function SelectAll({
  ids,
  selected,
  onChange,
}: {
  ids: string[];
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-xs text-muted-foreground">
      <input
        type="checkbox"
        className="h-3.5 w-3.5 accent-[var(--signal)]"
        checked={ids.length > 0 && ids.every((id) => selected.has(id))}
        onChange={(event) => onChange(event.target.checked ? new Set(ids) : new Set())}
      />
      Select all
    </label>
  );
}
