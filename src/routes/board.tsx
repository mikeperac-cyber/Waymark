import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Columns3, CalendarDays, ChevronLeft, ChevronRight, Plus, Sparkles } from "lucide-react";
import { useStore } from "@/lib/store";
import type { Task } from "@/lib/types";
import { TASK_STATUSES, priorityRank } from "@/lib/types";
import { today, addDays, formatDate, startOfWeek } from "@/lib/dates";
import { PageHeader, Button, PriorityBadge, inputCls, useDebounced } from "@/components/common";
import { TaskDialog } from "@/components/dialogs";
import { AIBatchDialog } from "@/components/ai/ai-batch";
import type { BatchItem } from "@/lib/ai/batch";
import { cn } from "@/lib/utils";

const STATUS_COLUMNS: Task["status"][] = ["todo", "doing", "done"];

/* ---------- Kanban board ---------- */

function Board({
  onEdit,
  onPlan,
}: {
  onEdit: (t: Task) => void;
  onPlan: (plan: { label: string; items: BatchItem[] }) => void;
}) {
  const data = useStore((s) => s.data);
  const updateTask = useStore((s) => s.updateTask);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounced(query);

  const tasks = useMemo(() => {
    const q = debouncedQuery.toLowerCase();
    return data.tasks.filter(
      (t) => !t.archivedAt && (!q || t.title.toLowerCase().includes(q) || t.details.toLowerCase().includes(q)),
    );
  }, [data.tasks, debouncedQuery]);

  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<Task["status"] | null>(null);

  const drop = (status: Task["status"]) => {
    if (dragId) {
      const task = data.tasks.find((t) => t.id === dragId);
      if (task && task.status !== status) updateTask(dragId, { status });
    }
    setDragId(null);
    setOverCol(null);
  };

  return (
    <>
      <input
        aria-label="Search board"
        className={`${inputCls} mb-4 max-w-xs`}
        placeholder="Search tasks…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="grid gap-4 md:grid-cols-3">
        {STATUS_COLUMNS.map((status) => {
          const items = tasks
            .filter((t) => t.status === status)
            .sort(
              (a, b) =>
                (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") ||
                priorityRank(b.priority) - priorityRank(a.priority),
            );
          const meta = TASK_STATUSES.find((s) => s.value === status);
          return (
            <div
              key={status}
              onDragOver={(e) => {
                e.preventDefault();
                setOverCol(status);
              }}
              onDragLeave={() => setOverCol((c) => (c === status ? null : c))}
              onDrop={() => drop(status)}
              className={cn(
                "flex min-h-[120px] flex-col rounded-xl border bg-card/50 p-3 transition-colors",
                overCol === status ? "border-primary bg-signal-soft/30" : "border-border",
              )}
            >
              <h2 className="eyebrow mb-3 flex items-center justify-between gap-2">
                {meta?.label ?? status}
                <span className="ml-auto font-mono text-[11px] text-muted-foreground">{items.length}</span>
                {items.length > 0 && (
                  <button
                    type="button"
                    className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    title={`Ask the AI to plan the next actions for this column`}
                    aria-label={`Plan ${meta?.label ?? status} with AI`}
                    onClick={() =>
                      onPlan({
                        label: `${meta?.label ?? status} — plan with AI`,
                        items: items.map((t) => ({ type: "task" as const, title: t.title, text: t.details })),
                      })
                    }
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                  </button>
                )}
              </h2>
              <div className="flex flex-col gap-2">
                {items.map((t) => (
                  <div
                    key={t.id}
                    draggable
                    onDragStart={() => setDragId(t.id)}
                    onDragEnd={() => {
                      setDragId(null);
                      setOverCol(null);
                    }}
                    className={cn(
                      "cursor-grab rounded-lg border border-border bg-card p-3 shadow-sm transition-opacity active:cursor-grabbing",
                      dragId === t.id && "opacity-50",
                    )}
                  >
                    <button
                      className="w-full text-left text-sm font-medium hover:underline"
                      onClick={() => onEdit(t)}
                    >
                      {t.title}
                    </button>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <PriorityBadge priority={t.priority} />
                      {t.dueDate && (
                        <span
                          className={cn(
                            "text-xs",
                            t.status !== "done" && t.dueDate < today()
                              ? "font-medium text-destructive"
                              : "text-muted-foreground",
                          )}
                        >
                          {formatDate(t.dueDate)}
                        </span>
                      )}
                    </div>
                    {t.parent?.type === "tool" && (
                      <Link
                        className="mt-1 block text-xs text-primary hover:underline"
                        to="/tools/$toolId"
                        params={{ toolId: t.parent.id }}
                      >
                        {data.tools.find((tool) => tool.id === t.parent?.id)?.name ?? "Tool"}
                      </Link>
                    )}
                  </div>
                ))}
                {!items.length && (
                  <p className="py-6 text-center text-xs text-muted-foreground">Drop tasks here</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

/* ---------- Week calendar ---------- */

function WeekCalendar({ onEdit }: { onEdit: (t: Task) => void }) {
  const data = useStore((s) => s.data);
  const updateTask = useStore((s) => s.updateTask);
  const weekStartsOn = data.settings.weekStartsOn;
  const [weekOffset, setWeekOffset] = useState(0);
  const t = today();
  const weekStart = useMemo(
    () => addDays(startOfWeek(t, weekStartsOn), weekOffset * 7),
    [t, weekStartsOn, weekOffset],
  );

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const dayNames = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        new Date(2024, 0, 7 + ((weekStartsOn + i) % 7)).toLocaleDateString(undefined, { weekday: "short" }),
      ),
    [weekStartsOn],
  );

  const byDay = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const d of days) map.set(d, []);
    for (const task of data.tasks) {
      if (task.archivedAt || !task.dueDate) continue;
      map.get(task.dueDate)?.push(task);
    }
    for (const list of map.values()) {
      list.sort((a, b) => priorityRank(b.priority) - priorityRank(a.priority));
    }
    return map;
  }, [data.tasks, days]);

  const [dragId, setDragId] = useState<string | null>(null);
  const [overDay, setOverDay] = useState<string | null>(null);

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm font-medium">
          {formatDate(weekStart)} – {formatDate(addDays(weekStart, 6))}
        </p>
        <div className="flex items-center gap-1">
          <Button variant="icon" title="Previous week" onClick={() => setWeekOffset((w) => w - 1)}>
            <ChevronLeft size={16} />
          </Button>
          <Button variant="ghost" onClick={() => setWeekOffset(0)}>
            This week
          </Button>
          <Button variant="icon" title="Next week" onClick={() => setWeekOffset((w) => w + 1)}>
            <ChevronRight size={16} />
          </Button>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-7">
        {days.map((d, i) => {
          const items = byDay.get(d) ?? [];
          const isToday = d === t;
          return (
            <div
              key={d}
              onDragOver={(e) => {
                e.preventDefault();
                setOverDay(d);
              }}
              onDragLeave={() => setOverDay((x) => (x === d ? null : x))}
              onDrop={() => {
                if (dragId) updateTask(dragId, { dueDate: d });
                setDragId(null);
                setOverDay(null);
              }}
              className={cn(
                "flex min-h-[140px] flex-col rounded-lg border p-2 transition-colors",
                overDay === d ? "border-primary bg-signal-soft/30" : "border-border bg-card/50",
                isToday && "ring-1 ring-primary",
              )}
            >
              <p className={cn("eyebrow mb-2", isToday && "text-primary")}>
                {dayNames[i]} {Number(d.slice(8))}
              </p>
              <div className="flex flex-col gap-1.5">
                {items.map((task) => (
                  <div
                    key={task.id}
                    draggable
                    onDragStart={() => setDragId(task.id)}
                    onDragEnd={() => {
                      setDragId(null);
                      setOverDay(null);
                    }}
                    className={cn(
                      "cursor-grab rounded-md border border-border bg-background px-2 py-1.5 text-xs shadow-sm",
                      task.status === "done" && "line-through opacity-60",
                      dragId === task.id && "opacity-50",
                    )}
                    title={task.title}
                  >
                    <button className="w-full truncate text-left hover:underline" onClick={() => onEdit(task)}>
                      {task.title}
                    </button>
                  </div>
                ))}
                {overDay === d && !items.length && (
                  <p className="py-3 text-center text-[10px] text-muted-foreground">Drop to schedule</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Drag cards between days to reschedule. Unscheduled tasks live on the board view.
      </p>
    </div>
  );
}

/* ---------- Page ---------- */

export function BoardPage() {
  const [view, setView] = useState<"board" | "week">("board");
  const [editing, setEditing] = useState<Task | null>(null);
  const [open, setOpen] = useState(false);
  const [planFor, setPlanFor] = useState<{ label: string; items: BatchItem[] } | null>(null);
  const openEdit = (t: Task) => {
    setEditing(t);
    setOpen(true);
  };
  const openNew = () => {
    setEditing(null);
    setOpen(true);
  };

  return (
    <>
      <PageHeader
        title="Task board"
        description="Move work by dragging it between columns, or switch to the week to place it on a day."
        actions={
          <div className="flex items-center gap-2">
            <div className="flex overflow-hidden rounded-md border border-border">
              <button
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium transition-colors",
                  view === "board" ? "bg-primary text-primary-foreground" : "hover:bg-muted",
                )}
                onClick={() => setView("board")}
              >
                <Columns3 size={14} />
                Board
              </button>
              <button
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium transition-colors",
                  view === "week" ? "bg-primary text-primary-foreground" : "hover:bg-muted",
                )}
                onClick={() => setView("week")}
              >
                <CalendarDays size={14} />
                Week
              </button>
            </div>
            <Button variant="primary" onClick={openNew}>
              <Plus size={16} />
              New task
            </Button>
          </div>
        }
      />
      {view === "board" ? <Board onEdit={openEdit} onPlan={setPlanFor} /> : <WeekCalendar onEdit={openEdit} />}
      <AIBatchDialog
        open={Boolean(planFor)}
        onOpenChange={(nextOpen) => !nextOpen && setPlanFor(null)}
        title={planFor?.label ?? "Plan with AI"}
        modes={["plan", "summarize"]}
        defaultMode="plan"
        items={planFor?.items ?? []}
      />
      <TaskDialog open={open} onOpenChange={setOpen} task={editing} />
    </>
  );
}