import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, Calendar, CheckCircle2, Clock, ListChecks } from "lucide-react";
import { useStore } from "@/lib/store";
import { today, compareDates } from "@/lib/dates";
import { PageHeader } from "@/components/common";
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

const QUADRANTS: { id: Quadrant; title: string; hint: string; color: string; icon: React.ReactNode }[] = [
  { id: "do", title: "Do First", hint: "Urgent & Important", color: "border-rose-400/50 bg-rose-500/5", icon: <AlertTriangle className="h-4 w-4 text-rose-500" /> },
  { id: "schedule", title: "Schedule", hint: "Important, Not Urgent", color: "border-sky-400/50 bg-sky-500/5", icon: <Calendar className="h-4 w-4 text-sky-500" /> },
  { id: "delegate", title: "Delegate", hint: "Urgent, Not Important", color: "border-amber-400/50 bg-amber-500/5", icon: <Clock className="h-4 w-4 text-amber-500" /> },
  { id: "eliminate", title: "Eliminate", hint: "Neither Urgent nor Important", color: "border-border bg-muted/30", icon: <CheckCircle2 className="h-4 w-4 text-muted-foreground" /> },
];

function TaskCard({ task }: { task: Task }) {
  const updateTask = useStore((s) => s.updateTask);
  const isDone = task.status === "done";
  return (
    <div className="flex items-start gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm">
      <button
        type="button"
        className="mt-0.5 shrink-0 rounded border border-border p-0.5 transition-colors hover:border-primary"
        onClick={() => updateTask(task.id, { status: isDone ? "todo" : "done" })}
        aria-label={isDone ? "Mark incomplete" : "Mark complete"}
      >
        {isDone ? <CheckCircle2 className="h-3.5 w-3.5 text-primary" /> : <span className="block h-3.5 w-3.5" />}
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn("leading-snug", isDone && "line-through text-muted-foreground")}>{task.title}</p>
        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="capitalize">{task.priority}</span>
          {task.dueDate && <span>· due {task.dueDate}</span>}
          {task.tags.slice(0, 2).map((t) => <span key={t} className="rounded bg-muted px-1.5 py-0.5">#{t}</span>)}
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
      <PageHeader title="Eisenhower Matrix" count={totalActive} />
      {totalActive === 0 ? (
        <div className="flex flex-col items-center gap-3 py-16 text-center text-muted-foreground">
          <ListChecks className="h-10 w-10 opacity-30" />
          <p>No active tasks to prioritise.</p>
          <Link to="/tasks" className="text-sm text-primary underline">Add tasks</Link>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {QUADRANTS.map((q) => (
            <div key={q.id} className={cn("rounded-xl border p-4", q.color)}>
              <div className="mb-3 flex items-center gap-2">
                {q.icon}
                <div>
                  <h3 className="font-display text-sm font-semibold">{q.title}</h3>
                  <p className="text-xs text-muted-foreground">{q.hint}</p>
                </div>
                <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                  {grouped[q.id].length}
                </span>
              </div>
              <div className="space-y-2">
                {grouped[q.id].length === 0 ? (
                  <p className="py-4 text-center text-xs text-muted-foreground/60">Nothing here</p>
                ) : (
                  grouped[q.id].slice(0, 12).map((t) => <TaskCard key={t.id} task={t} />)
                )}
                {grouped[q.id].length > 12 && (
                  <p className="text-center text-xs text-muted-foreground">
                    +{grouped[q.id].length - 12} more
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
