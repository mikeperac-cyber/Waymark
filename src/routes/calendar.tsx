import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, ListChecks, Bell } from "lucide-react";
import { useStore } from "@/lib/store";
import { PageHeader, Panel } from "@/components/common";
import { cn } from "@/lib/utils";
import { today, addDays, localDate, formatDate } from "@/lib/dates";
import { openUrl } from "@/lib/platform";

export function CalendarPage() {
  const navigate = useNavigate();
  const data = useStore((s) => s.data);
  const updateTask = useStore((s) => s.updateTask);
  const [cursor, setCursor] = useState(today().slice(0, 7) + "-01");
  const [dragOverDay, setDragOverDay] = useState<string | null>(null);

  const monthStart = cursor.slice(0, 7) + "-01";
  const first = new Date(`${monthStart}T12:00:00`);
  const startWeekday = (first.getDay() + 6) % 7; // Monday=0
  const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();

  const cells: (string | null)[] = [];
  for (let i = 0; i < startWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    const dd = `${cursor.slice(0, 7)}-${String(d).padStart(2, "0")}`;
    cells.push(dd);
  }

  const tasksByDate = useMemo(() => {
    const m = new Map<string, typeof data.tasks>();
    for (const t of data.tasks) {
      if (t.archivedAt || !t.dueDate) continue;
      const arr = m.get(t.dueDate) ?? [];
      arr.push(t);
      m.set(t.dueDate, arr);
    }
    return m;
  }, [data.tasks]);

  const remindersByDate = useMemo(() => {
    const m = new Map<string, typeof data.reminders>();
    for (const r of data.reminders) {
      if (r.archivedAt || r.done) continue;
      const day = localDate(new Date(r.remindAt));
      const arr = m.get(day) ?? [];
      arr.push(r);
      m.set(day, arr);
    }
    return m;
  }, [data.reminders]);

  const prevMonth = () => {
    const d = new Date(`${monthStart}T12:00:00`);
    d.setMonth(d.getMonth() - 1);
    setCursor(localDate(d).slice(0, 7) + "-01");
  };
  const nextMonth = () => {
    const d = new Date(`${monthStart}T12:00:00`);
    d.setMonth(d.getMonth() + 1);
    setCursor(localDate(d).slice(0, 7) + "-01");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Calendar"
        description="Tasks and reminders by day."
        actions={
          <div className="flex items-center gap-2">
            <button className="btn-ghost" onClick={prevMonth} aria-label="Previous month">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="font-display text-sm font-semibold">
              {new Date(`${monthStart}T12:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" })}
            </span>
            <button className="btn-ghost" onClick={nextMonth} aria-label="Next month">
              <ChevronRight className="h-4 w-4" />
            </button>
            <button className="btn-secondary" onClick={() => setCursor(today().slice(0, 7) + "-01")}>
              Today
            </button>
          </div>
        }
      />
      <Panel title="Month" hue="plan">
        <div className="grid grid-cols-7 gap-px bg-border text-xs">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <div key={d} className="bg-card p-2 text-center font-medium text-muted-foreground">{d}</div>
          ))}
          {cells.map((day, i) => {
            if (!day) return <div key={i} className="bg-card/50 min-h-[90px]" />;
            const isToday = day === today();
            const tasks = tasksByDate.get(day) ?? [];
            const rems = remindersByDate.get(day) ?? [];
            return (
              <div
                key={day}
                className={cn("bg-card min-h-[90px] p-1.5", isToday && "ring-2 ring-inset ring-signal", dragOverDay === day && "bg-accent/40")}
                onDragOver={(e) => { e.preventDefault(); setDragOverDay(day); }}
                onDragLeave={() => setDragOverDay(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverDay(null);
                  const id = e.dataTransfer.getData("text/task-id");
                  if (id) updateTask(id, { dueDate: day });
                }}
              >
                <div className="text-[11px] font-medium text-muted-foreground">{day.slice(8)}</div>
                <div className="mt-1 space-y-0.5">
                  {tasks.slice(0, 3).map((t) => (
                    <button
                      key={t.id}
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData("text/task-id", t.id)}
                      onClick={() => navigate({ to: "/tasks" })}
                      className="block w-full truncate rounded bg-section-plan-soft px-1 py-0.5 text-left text-[10px] text-section-plan cursor-move"
                      title={t.title}
                    >
                      <ListChecks className="mr-0.5 inline h-2.5 w-2.5" />
                      {t.title}
                    </button>
                  ))}
                  {rems.slice(0, 2).map((r) => (
                    <div
                      key={r.id}
                      className="truncate rounded bg-warning-soft px-1 py-0.5 text-[10px] text-warning"
                      title={r.title}
                    >
                      <Bell className="mr-0.5 inline h-2.5 w-2.5" />
                      {r.title}
                    </div>
                  ))}
                  {tasks.length + rems.length > 5 && (
                    <div className="text-[10px] text-muted-foreground">+{tasks.length + rems.length - 5} more</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Panel>
    </div>
  );
}

CalendarPage.pageHead = () => ({ title: "Calendar", description: "Tasks and reminders by day." });
