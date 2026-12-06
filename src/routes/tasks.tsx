import { cn } from "@/lib/utils";
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Plus, ListChecks, Archive, Pencil } from "lucide-react";
import { useStore } from "@/lib/store";
import type { Task } from "@/lib/types";
import { priorityRank } from "@/lib/types";
import { today, formatDate } from "@/lib/dates";
import { PageHeader, Button, EmptyState, PriorityBadge, Checkbox, Toolbar, inputCls, useDebounced, undoToast } from "@/components/common";
import { TaskEditor } from "@/components/task-editor-extension";
import { BulkEditBar, SelectAll } from "@/components/bulk-edit-bar";
import { RelatedItems } from "@/components/related-items";
import { PeekButton } from "@/components/item-peek";

export function TasksPage() {
  const data = useStore((s) => s.data);
  const updateTask = useStore((s) => s.updateTask);
  const archiveItem = useStore((s) => s.archiveItem);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounced(query);
  const [status, setStatus] = useState("open");
  const [priority, setPriority] = useState("all");
  const [editing, setEditing] = useState<Task | null>(null);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const tasks = useMemo(() => {
    const q = debouncedQuery.toLowerCase();
    return data.tasks
      .filter(
        (t) =>
          !t.archivedAt &&
          (!q || t.title.toLowerCase().includes(q)) &&
          (status === "all" || (status === "open" ? t.status !== "done" : t.status === status)) &&
          (priority === "all" || t.priority === priority),
      )
      .sort(
        (a, b) =>
          (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") ||
          priorityRank(b.priority) - priorityRank(a.priority),
      );
  }, [data.tasks, debouncedQuery, status, priority]);

  const t = today();
  const groups = ["Overdue", "Today", "Upcoming", "No due date", "Completed"] as const;
  const GROUP_META: Record<(typeof groups)[number], { hue: string }> = {
    Overdue: { hue: "var(--destructive)" },
    Today: { hue: "var(--section-plan)" },
    Upcoming: { hue: "var(--section-capture)" },
    "No due date": { hue: "var(--section-system)" },
    Completed: { hue: "var(--success)" },
  };
  const group = (task: Task) =>
    task.status === "done"
      ? "Completed"
      : !task.dueDate
        ? "No due date"
        : task.dueDate < t
          ? "Overdue"
          : task.dueDate === t
            ? "Today"
            : "Upcoming";

  return (
    <>
      <PageHeader
        title="Tasks"
        count={tasks.length}
        description="Sorted by what is due first, then by priority. Grouped so the overdue work cannot hide."
        actions={
          <Button
            variant="primary"
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <Plus size={16} />
            New task
          </Button>
        }
      />

      <Toolbar className="mb-5">
        <input
          aria-label="Search tasks"
          className={`${inputCls} max-w-xs`}
          placeholder="Search tasks…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label="Task status"
          className={cn(inputCls, "w-auto")}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          {["open", "all", "todo", "doing", "done"].map((s) => (
            <option key={s} value={s}>
              {s === "open"
                ? "Open tasks"
                : s === "all"
                  ? "All statuses"
                  : s === "todo"
                    ? "To do"
                    : s === "doing"
                      ? "Doing"
                      : "Completed"}
            </option>
          ))}
        </select>
        <select
          aria-label="Task priority"
          className={cn(inputCls, "w-auto")}
          value={priority}
          onChange={(e) => setPriority(e.target.value)}
        >
          {["all", "urgent", "high", "medium", "low"].map((s) => (
            <option key={s} value={s}>
              {s === "all" ? "All priorities" : s}
            </option>
          ))}
        </select>
        <div className="ml-auto flex items-center">
          <SelectAll ids={tasks.map((x) => x.id)} selected={selected} onChange={setSelected} />
        </div>
      </Toolbar>
      <BulkEditBar type="task" ids={[...selected]} onClear={() => setSelected(new Set())} />

      {!tasks.length && <EmptyState icon={<ListChecks />} title="No tasks here" body="" hue="plan" />}

      {groups.map((g) => {
        const items = tasks.filter((x) => group(x) === g);
        const meta = GROUP_META[g];
        return items.length ? (
          <section key={g} className="mb-6">
            <h2 className="mb-2 flex items-center gap-1.5 px-0.5 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: meta.hue }} />
              {g}
              <span className="tabular font-normal text-muted-foreground/70">· {items.length}</span>
            </h2>
            <div className="space-y-px">
              {items.map((x) => (
                <div id={x.id} key={x.id} className="row group/row">
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 shrink-0 accent-[var(--signal)]"
                    aria-label={`Select ${x.title}`}
                    checked={selected.has(x.id)}
                    onChange={(event) => {
                      const next = new Set(selected);
                      if (event.target.checked) next.add(x.id);
                      else next.delete(x.id);
                      setSelected(next);
                    }}
                  />
                  <Checkbox
                    checked={x.status === "done"}
                    label={`Complete ${x.title}`}
                    onChange={(next) => updateTask(x.id, { status: next ? "done" : "todo" })}
                  />
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      className={`block max-w-full truncate text-left text-sm hover:underline ${
                        x.status === "done" ? "text-muted-foreground line-through" : ""
                      }`}
                      onClick={() => {
                        setEditing(x);
                        setOpen(true);
                      }}
                    >
                      {x.title}
                    </button>
                    {x.details && (
                      <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{x.details}</p>
                    )}
                    {x.parent?.type === "tool" && (
                      <Link
                        className="mt-0.5 inline-block text-xs text-section-capture hover:underline"
                        to="/tools/$toolId"
                        params={{ toolId: x.parent.id }}
                      >
                        {data.tools.find((tool) => tool.id === x.parent?.id)?.name ?? "Tool"}
                      </Link>
                    )}
                    <RelatedItems type="task" id={x.id} tags={x.tags} className="mt-1" />
                  </div>
                  <PriorityBadge priority={x.priority} />
                  <span className="tabular w-20 shrink-0 text-right text-xs text-muted-foreground">
                    {x.dueDate ? formatDate(x.dueDate) : ""}
                  </span>
                  <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100">
                    <PeekButton type="task" id={x.id} />
                    <Button
                      variant="icon"
                      title="Edit task"
                      onClick={() => {
                        setEditing(x);
                        setOpen(true);
                      }}
                    >
                      <Pencil size={14} />
                    </Button>
                    <Button variant="icon" title="Archive task" onClick={() => { archiveItem("task", x.id); undoToast("Archived task", () => useStore.getState().undo()); }}>
                      <Archive size={14} />
                    </Button>
                  </span>
                </div>
              ))}
            </div>
          </section>
        ) : null;
      })}

      <TaskEditor open={open} onOpenChange={setOpen} taskId={editing?.id} defaultTitle={editing?.title} defaultDetails={editing?.details} />
    </>
  );
}
