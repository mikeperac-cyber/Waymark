import { useMemo, useState } from "react";
import { Bell, Plus, Pencil, Archive, Clock, Check, RotateCcw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import type { Reminder } from "@/lib/types";
import { formatDateTime } from "@/lib/dates";
import {
  PageHeader,
  Button,
  EmptyState,
  inputCls,
  btnGhost,
  ConfirmDialog,
  Toolbar,
  undoToast,
} from "@/components/common";
import { ReminderDialog } from "@/components/dialogs";
import { PeekButton } from "@/components/item-peek";
import { SelectAll } from "@/components/bulk-edit-bar";
import { cn } from "@/lib/utils";

export function RemindersPage() {
  const data = useStore((s) => s.data);
  const updateReminder = useStore((s) => s.updateReminder);
  const archiveItem = useStore((s) => s.archiveItem);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Reminder | null>(null);
  const [filter, setFilter] = useState("pending");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);

  const items = useMemo(
    () =>
      data.reminders
        .filter((r) => !r.archivedAt && (filter === "all" || (filter === "done" ? r.done : !r.done)))
        .sort((a, b) => a.remindAt.localeCompare(b.remindAt)),
    [data.reminders, filter],
  );

  const ids = items.map((r) => r.id);
  const picked = ids.filter((id) => selected.has(id));

  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    setSelected(next);
  };

  const bulk = (fn: () => void) => {
    fn();
    setSelected(new Set());
  };

  const snooze = () => {
    const remindAt = new Date(Date.now() + 900_000).toISOString();
    useStore.getState().updateReminders(picked, { remindAt });
    toast.success(`Snoozed ${picked.length} reminder${picked.length === 1 ? "" : "s"} 15 min`);
  };

  return (
    <>
      <PageHeader
        title="Reminders"
        count={items.length}
        description="One-off and repeating nudges, in time order. Snooze in bulk or clear the ones that are done."
        actions={
          <Button
            variant="primary"
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <Plus size={16} />
            New reminder
          </Button>
        }
      />
      <Toolbar>
        <select
          aria-label="Reminder filter"
          className={cn(inputCls, "w-auto")}
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setSelected(new Set());
          }}
        >
          <option value="pending">Pending</option>
          <option value="done">Completed</option>
          <option value="all">All reminders</option>
        </select>
        {items.length > 0 && (
          <div className="ml-auto flex items-center">
            <SelectAll ids={ids} selected={selected} onChange={setSelected} />
          </div>
        )}
      </Toolbar>

      {picked.length > 0 && (
        <div className="surface mb-3 flex flex-wrap items-center gap-2 px-3 py-2">
          <span className="text-sm font-medium">{picked.length} selected</span>
          <button
            className={btnGhost}
            onClick={() =>
              bulk(() => {
                useStore.getState().updateReminders(picked, { done: true });
                toast.success("Marked done");
              })
            }
          >
            <Check className="h-4 w-4" /> Done
          </button>
          <button
            className={btnGhost}
            onClick={() =>
              bulk(() => {
                useStore.getState().updateReminders(picked, { done: false });
                toast.success("Reopened");
              })
            }
          >
            <RotateCcw className="h-4 w-4" /> Reopen
          </button>
          <button className={btnGhost} onClick={() => bulk(snooze)}>
            <Clock className="h-4 w-4" /> Snooze 15 min
          </button>
          <button
            className={btnGhost}
            onClick={() =>
              bulk(() => {
                useStore.getState().archiveItems("reminder", picked);
                undoToast("Archived reminders", () => useStore.getState().undo());
              })
            }
          >
            <Archive className="h-4 w-4" /> Archive
          </button>
          <button
            className={cn(btnGhost, "text-destructive hover:text-destructive")}
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 className="h-4 w-4" /> Delete
          </button>
          <button className={btnGhost} onClick={() => setSelected(new Set())}>
            <X className="h-4 w-4" /> Clear
          </button>
        </div>
      )}

      {!items.length && <EmptyState icon={<Bell />} title="No reminders here" body="" hue="plan" />}

      <div className="divide-y divide-border">
        {items.map((r) => (
          <div id={r.id} key={r.id} className="flex flex-wrap items-center gap-3 px-1 py-4 transition-colors hover:bg-muted/30">
            <input
              type="checkbox"
              checked={selected.has(r.id)}
              onChange={(e) => toggle(r.id, e.target.checked)}
              className="h-4 w-4 accent-[var(--signal)]"
              aria-label={`Select ${r.title}`}
            />
            <Bell size={18} className={r.done ? "text-muted-foreground" : "text-primary"} />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{r.title}</p>
              {r.message && <p className="text-sm text-muted-foreground">{r.message}</p>}
              <p className="text-xs text-muted-foreground">
                {formatDateTime(r.remindAt)}
                {r.repeat !== "none" && ` · ${r.repeat}`}
              </p>
            </div>
            <Button onClick={() => updateReminder(r.id, { done: !r.done })}>
              {r.done ? "Reopen" : "Done"}
            </Button>
            {!r.done && (
              <Button
                title="Snooze for 15 minutes"
                onClick={() =>
                  updateReminder(r.id, { remindAt: new Date(Date.now() + 900_000).toISOString() })
                }
              >
                <Clock size={14} />
                15 min
              </Button>
            )}
            <PeekButton type="reminder" id={r.id} />
            <Button
              variant="icon"
              title="Edit reminder"
              onClick={() => {
                setEditing(r);
                setOpen(true);
              }}
            >
              <Pencil size={14} />
            </Button>
            <Button
              variant="icon"
              title="Archive reminder"
              onClick={() => { archiveItem("reminder", r.id); undoToast("Archived reminder", () => useStore.getState().undo()); }}
            >
              <Archive size={14} />
            </Button>
          </div>
        ))}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${picked.length} reminder${picked.length === 1 ? "" : "s"}?`}
        body="This permanently removes the selected reminders. You can undo right after, or archive them instead."
        confirmLabel="Delete"
        onConfirm={() => {
          useStore.getState().removeItems("reminder", picked);
          undoToast("Deleted reminders", () => useStore.getState().undo());
          setSelected(new Set());
          toast.success("Deleted");
        }}
      />

      <ReminderDialog open={open} onOpenChange={setOpen} reminder={editing} />
    </>
  );
}
