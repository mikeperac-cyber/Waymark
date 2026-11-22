import { useCallback, useMemo } from "react";
import { BarChart3, CheckCircle2, Clock, Activity, Link2, StickyNote, FileText, Bell } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { useStore } from "@/lib/store";
import { PageHeader, Panel, btnSecondary } from "@/components/common";
import { cn } from "@/lib/utils";
import { today, addDays, compareDates, formatDate } from "@/lib/dates";

export function ReviewPage() {
  const navigate = useNavigate();
  const data = useStore((s) => s.data);
  const weekAgo = addDays(today(), -6);

  const weekTasks = data.tasks.filter(
    (t) =>
      !t.archivedAt &&
      ((t.completedAt && compareDates(t.completedAt.slice(0, 10), weekAgo) >= 0) ||
        compareDates(t.createdAt.slice(0, 10), weekAgo) >= 0),
  );
  const doneThisWeek = weekTasks.filter(
    (t) =>
      t.status === "done" &&
      t.completedAt &&
      compareDates(t.completedAt.slice(0, 10), weekAgo) >= 0,
  );
  const openTasks = data.tasks.filter((t) => !t.archivedAt && t.status !== "done");
  const overdue = openTasks.filter(
    (t) => t.dueDate && compareDates(t.dueDate, today()) < 0,
  );
  const dueToday = openTasks.filter((t) => t.dueDate === today());

  const linksThisWeek = data.links.filter(
    (l) => !l.archivedAt && compareDates(l.createdAt.slice(0, 10), weekAgo) >= 0,
  );
  const notesThisWeek = data.notes.filter(
    (n) => !n.archivedAt && compareDates(n.createdAt.slice(0, 10), weekAgo) >= 0,
  );
  const docsThisWeek = data.docs.filter(
    (d) => !d.archivedAt && compareDates(d.createdAt.slice(0, 10), weekAgo) >= 0,
  );
  const remindersThisWeek = data.reminders.filter(
    (r) => !r.archivedAt && !r.done && compareDates(r.remindAt.slice(0, 10), weekAgo) <= 0 && compareDates(r.remindAt.slice(0, 10), today()) >= 0,
  );

  const journalStreak = useMemo(() => {
    let streak = 0;
    let d = today();
    const set = new Set(data.journalEntries.map((e) => e.date));
    while (set.has(d)) {
      streak++;
      d = addDays(d, -1);
    }
    return streak;
  }, [data.journalEntries]);

  const focusTimeMinutes = data.focusSessions.reduce(
    (acc, s) => (s.status === "complete" ? acc + s.elapsedSeconds / 60 : acc),
    0,
  );

  const stat = (
    icon: React.ReactNode,
    value: number | string,
    label: string,
    hueClass: string,
  ) => (
    <div className={cn("p-3 rounded-xl border border-border bg-card", hueClass)}>
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        {icon}
      </div>
      <div className="mt-2 flex items-baseline gap-1">
        <span className="font-display text-xl font-bold">{value}</span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{label}</p>
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Weekly Review"
        description={`Insights for ${formatDate(weekAgo)} — ${formatDate(today())}`}
      />

      {/* KPI row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stat(
          <CheckCircle2 className="h-5 w-5" />,
          doneThisWeek.length,
          "Tasks done this week",
          "bg-success-soft/20 border-success/30 text-success",
        )}
        {stat(
          <Clock className="h-5 w-5" />,
          Math.round(focusTimeMinutes),
          "Focus minutes logged",
          "bg-section-plan-soft/20 border-section-plan/30 text-section-plan",
        )}
        {stat(
          <Link2 className="h-5 w-5" />,
          linksThisWeek.length,
          "Links saved",
          "bg-section-capture-soft/20 border-section-capture/30 text-section-capture",
        )}
        {stat(
          <Activity className="h-5 w-5" />,
          journalStreak,
          "Journal streak (days)",
          "bg-section-write-soft/20 border-section-write/30 text-section-write",
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Upcoming & overdue */}
        <Panel
          title="Needs attention"
          hue="capture"
          icon={<AlertCircleFallback />}
          bodyClassName="p-3"
        >
          <div className="space-y-3">
            {overdue.length > 0 ? (
              <div className="row">
                <span className="flex shrink-0 items-center gap-1 text-destructive">
                  <Clock className="h-3.5 w-3.5" />
                  Overdue
                </span>
                <span className="flex-1 truncate text-sm">{overdue.length} task{overdue.length === 1 ? "" : "s"} past due</span>
                <span className="tabular shrink-0 text-destructive font-medium">{overdue.length}</span>
              </div>
            ) : (
              <div className="row">
                <span className="flex shrink-0 items-center gap-1 text-success">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  On track
                </span>
                <span className="flex-1 truncate text-sm">No overdue tasks</span>
              </div>
            )}
            {dueToday.length > 0 ? (
              <div className="row">
                <span className="flex shrink-0 items-center gap-1 text-warning">
                  <Bell className="h-3.5 w-3.5" />
                  Due today
                </span>
                <span className="flex-1 truncate text-sm">{dueToday.length} task{dueToday.length === 1 ? "" : "s"} due today</span>
                <span className="tabular shrink-0 text-warning font-medium">{dueToday.length}</span>
              </div>
            ) : (
              <div className="row">
                <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
                  <Clock className="h-3.5 w-3.5" />
                  Nothing due
                </span>
                <span className="flex-1 truncate text-sm">No tasks due today</span>
              </div>
            )}
            <div className="pt-3 border-t border-border">
              <button className={btnSecondary} onClick={() => navigate({ to: "/tasks" })}>
                <Clock className="h-4 w-4" /> Open task list
              </button>
            </div>
          </div>
        </Panel>

        {/* Activity by type */}
        <Panel
          title="Capture this week"
          hue="capture"
          icon={<FileText className="h-4 w-4" />}
          bodyClassName="p-3"
        >
          <div className="space-y-3">
            <div className="row">
              <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
                <Link2 className="h-3.5 w-3.5" />
                Links
              </span>
              <span className="flex-1 truncate text-sm">{linksThisWeek.length} saved</span>
              <span className="tabular shrink-0 font-medium">{linksThisWeek.length}</span>
            </div>
            <div className="row">
              <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
                <StickyNote className="h-3.5 w-3.5" />
                Notes
              </span>
              <span className="flex-1 truncate text-sm">{notesThisWeek.length} written</span>
              <span className="tabular shrink-0 font-medium">{notesThisWeek.length}</span>
            </div>
            <div className="row">
              <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
                <FileText className="h-3.5 w-3.5" />
                Documents
              </span>
              <span className="flex-1 truncate text-sm">{docsThisWeek.length} created</span>
              <span className="tabular shrink-0 font-medium">{docsThisWeek.length}</span>
            </div>
            <div className="row">
              <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
                <Bell className="h-3.5 w-3.5" />
                Reminders
              </span>
              <span className="flex-1 truncate text-sm">{remindersThisWeek.length} pending</span>
              <span className="tabular shrink-0 font-medium">{remindersThisWeek.length}</span>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}

ReviewPage.pageHead = () => ({
  title: "Weekly Review",
  description: "Workspace insights and progress at a glance.",
});

// Fallback icon component (lucide may not export AlertCircle in this version)
function AlertCircleFallback() {
  return (
    <svg
      className="h-5 w-5"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}
