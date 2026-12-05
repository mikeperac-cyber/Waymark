import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, Calendar, CheckCircle2, Clock, ListChecks } from "lucide-react";
import { useStore } from "@/lib/store";
import { today, compareDates, formatDate } from "@/lib/dates";
import { PageHeader, Checkbox, PriorityBadge, EmptyState } from "@/components/common";
import type { Task } from "@/lib/types";
import { cn } from "@/lib/utils";

type Quadrant = "do" | "schedule" | "delegate" | "eliminate";

/** Classify a task into an Eisenhower quadrant. */
function quadrant(t: Task): Quadrant {
  const isUrgent =
    t.priority === "urgent" ||
    (t.dueDate !== null && compareDates(t.dueDate, today()) <= 2);
  const isImportant = t.priority === "urgent" || t.priority === "high";
  if (isUrgent && isImportant) return "do";
  if (!isUrgent && isImportant) return "schedule";
  if (isUrgent && !isImportant) return "delegate";
  return "eliminate";
}

const QUADRANTS: {
  id: Quadrant;
  title: string;
  hint: string;
  /** Container tint — a full border plus a tinted fill, never a side stripe. */
  surface: string;
  /** Header chip, so the quadrant's identity reads before you parse the title. */
  chip: string;
  icon: React.ReactNode;
}[] = [
  {
    id: "do",
    title: "Do first",
    hint: "Urgent and important",
    surface: "border-destructive/25 bg-danger-soft",
    chip: "bg-destructive text-destructive-foreground",
    icon: <AlertTriangle className="h-4 w-4 text-destructive" />,
  },
  {
    id: "schedule",
    title: "Schedule",
    hint: "Important, not urgent",
    surface: "border-info/25 bg-info-soft",
    chip: "bg-info text-primary-foreground",
    icon: <Calendar className="h-4 w-4 text-info" />,
  },
  {
    id: "delegate",
    title: "Delegate",
    hint: "Urgent, not important",
    surface: "border-warning/35 bg-warning-soft",
    chip: "bg-warning text-primary-foreground",
    icon: <Clock className="h-4 w-4 text-warning" />,
  },
  {
    id: "eliminate",
    title: "Eliminate",
    hint: "Neither urgent nor important",
    surface: "border-border bg-muted/40",
    chip: "bg-muted-foreground text-background",
    icon: <CheckCircle2 className="h-4 w-4 text-muted-foreground" />,
  },
];

function TaskCard({ task }: { task: Task }) {
  const updateTask = useStore((s) => s.updateTask);
  const isDone = task.status === "done";
  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-border bg-card px-3 py-2 text-sm">
      <span className="mt-0.5">
        <Checkbox
          checked={isDone}
          label={isDone ? `Mark ${task.title} incomplete` : `Complete ${task.title}`}
          onChange={(next) => updateTask(task.id, { status: next ? "done" : "todo" })}
        />
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn("leading-snug", isDone && "text-muted-foreground line-through")}>
          {task.title}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
          <PriorityBadge priority={task.priority} />
          {task.dueDate && <span className="tabular">due {formatDate(task.dueDate)}</span>}
          {task.tags.slice(0, 2).map((t) => (
            <span key={t} className="rounded bg-muted px-1.5 py-0.5">
              {t}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export function EisenhowerPage() {
  const tasks = useStore((s) => s.data.tasks);

  const grouped = useMemo(() => {
    const map: Record<Quadrant, Task[]> = { do: [], schedule: [], delegate: [], eliminate: [] };
    for (const t of tasks) {
      if (t.archivedAt || t.status === "done") continue;
      map[quadrant(t)].push(t);
    }
    for (const q of Object.values(map)) {
      q.sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
    }
    return map;
  }, [tasks]);

  const totalActive = Object.values(grouped).reduce((s, a) => s + a.length, 0);

  return (
    <>
      <PageHeader
        title="Eisenhower matrix"
        count={totalActive}
        description="Every open task, sorted by whether it is urgent and whether it is important. Drag nothing — set a priority or a due date and the task moves itself."
      />
      {totalActive === 0 ? (
        <EmptyState
          icon={<ListChecks />}
          title="No open tasks to sort"
          body="Add a task with a priority or a due date and it will land in the right quadrant on its own."
          hue="plan"
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {QUADRANTS.map((q) => (
            <div key={q.id} className={cn("flex flex-col rounded-xl border p-4", q.surface)}>
              <div className="mb-3 flex items-start gap-2.5">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-card/70">
                  {q.icon}
                </span>
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-semibold tracking-[-0.01em]">{q.title}</h3>
                  <p className="text-[11px] text-muted-foreground">{q.hint}</p>
                </div>
                <span
                  className={cn(
                    "tabular ml-auto shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                    q.chip,
                  )}
                >
                  {grouped[q.id].length}
                </span>
              </div>
              <div className="space-y-2">
                {grouped[q.id].length === 0 ? (
                  <p className="py-4 text-center text-xs text-muted-foreground">Nothing here</p>
                ) : (
                  grouped[q.id].slice(0, 12).map((t) => <TaskCard key={t.id} task={t} />)
                )}
                {grouped[q.id].length > 12 && (
                  <Link
                    to="/tasks"
                    className="block pt-1 text-center text-xs text-muted-foreground hover:text-foreground"
                  >
                    +{grouped[q.id].length - 12} more in Tasks
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
