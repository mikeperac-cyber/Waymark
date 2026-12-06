import { useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bell,
  Clock,
  Eye,
  EyeOff,
  FileText,
  GripVertical,
  Link2,
  ListChecks,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  StickyNote,
  Upload,
  Wrench,
} from "lucide-react";
import { useStore } from "@/lib/store";
import {
  DASHBOARD_WIDGETS,
  normalizeDashboardLayout,
  type DashboardWidgetId,
} from "@/lib/dashboard-widgets";
import {
  today,
  addDays,
  compareDates,
  formatDate,
  formatDateTime,
  timeOfDay,
  relativeTime,
  localDate,
} from "@/lib/dates";
import { displayUrl, faviconUrl } from "@/lib/url";
import { openUrl } from "@/lib/platform";
import { TOOL_STATUSES, type Priority } from "@/lib/types";
import {
  PageHeader,
  Panel,
  Checkbox,
  btnPrimary,
  btnSecondary,
  btnIcon,
} from "@/components/common";
import { LinkDialog, ToolDialog } from "@/components/dialogs";
import { cn } from "@/lib/utils";

/* ---------- Section map ----------
   A single status line that doubles as navigation. It replaces four
   identical metric cards: same information, one row, and every number
   carries the hue of the section it belongs to, so the dashboard teaches
   the colour system used by the sidebar. */

const MAP_ITEMS = [
  { to: "/links", label: "Links", hue: "var(--section-capture)", key: "links" },
  { to: "/tools", label: "Tools", hue: "var(--section-capture)", key: "tools" },
  { to: "/tasks", label: "Tasks", hue: "var(--section-plan)", key: "tasks" },
  { to: "/notes", label: "Notes", hue: "var(--section-write)", key: "notes" },
  { to: "/docs", label: "Docs", hue: "var(--section-write)", key: "docs" },
  { to: "/tags", label: "Tags", hue: "var(--section-curate)", key: "tags" },
] as const;

function SectionMap({ counts }: { counts: Record<string, number> }) {
  return (
    <nav className="panel flex divide-x divide-border overflow-hidden" aria-label="Workspace summary">
      {MAP_ITEMS.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          className="group flex min-w-0 flex-1 flex-col gap-0.5 px-4 py-3 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span className="flex items-center gap-1.5">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ background: item.hue }}
            />
            <span className="truncate text-[11px] font-medium text-muted-foreground">
              {item.label}
            </span>
          </span>
          <span className="tabular font-display text-lg font-bold leading-none">
            {counts[item.key] ?? 0}
          </span>
        </Link>
      ))}
    </nav>
  );
}

/* ---------- Focus list ----------
   Overdue tasks, today's tasks and today's reminders are one queue, not
   three separate boxes. They answer the same question: what needs me now? */

type FocusItem = {
  id: string;
  kind: "task" | "reminder";
  title: string;
  meta: string;
  overdue: boolean;
  priority?: Priority;
};

function FocusRow({ item }: { item: FocusItem }) {
  const updateTask = useStore((s) => s.updateTask);
  return (
    <div className="row">
      {item.kind === "task" ? (
        <Checkbox
          checked={false}
          label={`Complete ${item.title}`}
          onChange={(next) => {
            if (next) updateTask(item.id, { status: "done" });
          }}
        />
      ) : (
        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
          <Clock className="h-3.5 w-3.5 text-warning" />
        </span>
      )}
      <Link
        to={item.kind === "task" ? "/tasks" : "/reminders"}
        className="min-w-0 flex-1 truncate text-sm hover:underline"
      >
        {item.title}
      </Link>
      {item.overdue && (
        <span className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-destructive">
          <AlertTriangle className="h-3 w-3" />
          {item.meta}
        </span>
      )}
      {!item.overdue && (
        <span className="tabular shrink-0 text-[11px] text-muted-foreground">{item.meta}</span>
      )}
    </div>
  );
}

/* ---------- Dashboard ---------- */

export function Dashboard() {
  const data = useStore((s) => s.data);
  const toggleHabitCheck = useStore((s) => s.toggleHabitCheck);
  const [linkOpen, setLinkOpen] = useState(false);
  const [toolOpen, setToolOpen] = useState(false);
  const [customize, setCustomize] = useState(false);
  const dragId = useRef<DashboardWidgetId | null>(null);

  const layout = useMemo(
    () => normalizeDashboardLayout(data.settings.dashboardLayout),
    [data.settings.dashboardLayout],
  );
  const reorder = data.settings.dashboardReorder ?? "drag";

  const saveLayout = (next: { id: DashboardWidgetId; visible: boolean }[]) =>
    useStore.getState().updateSettings({ dashboardLayout: next });

  const move = (id: DashboardWidgetId, delta: number) => {
    const i = layout.findIndex((w) => w.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= layout.length) return;
    const next = [...layout];
    const [item] = next.splice(i, 1);
    if (!item) return;
    next.splice(j, 0, item);
    saveLayout(next);
  };

  const toggleVisible = (id: DashboardWidgetId) =>
    saveLayout(layout.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)));

  const resetLayout = () =>
    saveLayout(DASHBOARD_WIDGETS.map((w) => ({ id: w.id, visible: true })));

  const onDragStart = (id: DashboardWidgetId) => (e: DragEvent<HTMLDivElement>) => {
    dragId.current = id;
    e.dataTransfer.effectAllowed = "move";
  };
  const onDragOver = (e: DragEvent<HTMLDivElement>) => e.preventDefault();
  const onDrop = (id: DashboardWidgetId) => (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const from = dragId.current;
    dragId.current = null;
    if (!from || from === id) return;
    const next = [...layout];
    const fi = next.findIndex((w) => w.id === from);
    const ti = next.findIndex((w) => w.id === id);
    if (fi < 0 || ti < 0) return;
    const [item] = next.splice(fi, 1);
    if (!item) return;
    next.splice(ti, 0, item);
    saveLayout(next);
  };

  const t = today();
  const weekAhead = addDays(t, 7);

  const m = useMemo(() => {
    const activeLinks = data.links.filter((l) => !l.archivedAt);
    const activeTools = data.tools.filter((x) => !x.archivedAt);
    const activeTasks = data.tasks.filter((x) => !x.archivedAt);
    const activeNotes = data.notes.filter((x) => !x.archivedAt);
    const activeDocs = data.docs.filter((x) => !x.archivedAt);
    const activeReminders = data.reminders.filter((x) => !x.archivedAt && !x.done);

    const open = activeTasks.filter((x) => x.status !== "done");
    const overdueTasks = open.filter((x) => x.dueDate && compareDates(x.dueDate, t) < 0);
    const todayTasks = open.filter((x) => x.dueDate === t);
    const todayReminders = activeReminders.filter((r) => localDate(new Date(r.remindAt)) <= t);

    // One queue, ordered by urgency: overdue first, then reminders by time.
    const focus: FocusItem[] = [
      ...overdueTasks
        .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""))
        .map<FocusItem>((task) => ({
          id: task.id,
          kind: "task",
          title: task.title,
          meta: formatDate(task.dueDate ?? t),
          overdue: true,
          priority: task.priority,
        })),
      ...todayTasks.map<FocusItem>((task) => ({
        id: task.id,
        kind: "task",
        title: task.title,
        meta: "today",
        overdue: false,
        priority: task.priority,
      })),
      ...todayReminders
        .sort((a, b) => a.remindAt.localeCompare(b.remindAt))
        .map<FocusItem>((r) => ({
          id: r.id,
          kind: "reminder",
          title: r.title,
          meta: timeOfDay(r.remindAt),
          overdue: false,
        })),
    ];

    const upcomingReminders = activeReminders
      .filter((r) => {
        const day = localDate(new Date(r.remindAt));
        return day > t && day <= weekAhead;
      })
      .sort((a, b) => a.remindAt.localeCompare(b.remindAt))
      .slice(0, 5);

    const upcomingTasks = open
      .filter((x) => x.dueDate && x.dueDate > t && x.dueDate <= weekAhead)
      .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""))
      .slice(0, 5);

    const recentLinks = [...activeLinks]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 5);
    const recentNotes = [...activeNotes]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 4);
    const staleInbox = activeLinks
      .filter((link) => {
        if (link.status !== "inbox") return false;
        const created = Date.parse(link.createdAt);
        return Number.isFinite(created) && Date.now() - created > 30 * 86_400_000;
      })
      .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
      .slice(0, 5);

    return {
      activeLinks,
      activeTools,
      activeNotes,
      activeDocs,
      activeReminders,
      open,
      overdueTasks,
      inboxLinkCount: activeLinks.filter((l) => l.status === "inbox").length,
      ideaToolCount: activeTools.filter((t) => t.status === "idea").length,
      overdueReminderCount: activeReminders.filter((r) => r.remindAt.slice(0, 10) < t).length,
      untaggedNoteCount: activeNotes.filter((n) => n.tags.length === 0).length,
      focus,
      upcomingReminders,
      upcomingTasks,
      recentLinks,
      recentNotes,
      staleInbox,
    };
  }, [data, t, weekAhead]);

  const isEmpty =
    m.activeLinks.length +
      m.activeTools.length +
      m.open.length +
      m.activeNotes.length +
      m.activeReminders.length ===
    0;

  const counts = {
    links: m.activeLinks.length,
    tools: m.activeTools.length,
    tasks: m.open.length,
    notes: m.activeNotes.length,
    docs: m.activeDocs.length,
    tags: new Set(
      [...data.links, ...data.tools, ...data.tasks, ...data.notes, ...data.docs].flatMap(
        (x) => x.tags,
      ),
    ).size,
  };

  if (isEmpty) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center text-center">
        <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-signal-soft text-signal">
          <Sparkles className="h-8 w-8" />
        </div>
        <h1 className="font-display text-3xl font-bold tracking-[-0.03em]">Welcome to Waymark</h1>
        <p className="mt-2.5 max-w-[46ch] text-sm leading-relaxed text-muted-foreground">
          One quiet place for the links you save, the tools you're trying, and the tasks, notes and
          reminders that go with them. Everything stays on this machine.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button className={btnPrimary} onClick={() => setLinkOpen(true)}>
            <Link2 className="h-4 w-4" /> Save your first link
          </button>
          <button className={btnSecondary} onClick={() => setToolOpen(true)}>
            <Wrench className="h-4 w-4" /> Add a tool
          </button>
          <Link to="/links" className={btnSecondary}>
            <Upload className="h-4 w-4" /> Import bookmarks
          </Link>
          <LinkDialog open={linkOpen} onOpenChange={setLinkOpen} />
          <ToolDialog open={toolOpen} onOpenChange={setToolOpen} />
        </div>
      </div>
    );
  }

  const dueTodayCount = m.focus.filter((f) => !f.overdue).length;
  const summary = m.overdueTasks.length
    ? `${m.overdueTasks.length} overdue · ${dueTodayCount} for today`
    : dueTodayCount
      ? `${dueTodayCount} waiting on you`
      : "Nothing due — a good day to plan ahead";

  /* Each widget is a stable id plus its panel. The id lets the saved layout
     reorder and hide panels without the page needing to understand them. */
  const widgetNodes: Record<DashboardWidgetId, ReactNode> = {
    today: (
      <Panel
        title="Needs you today"
        hue="plan"
        icon={<ListChecks className="h-3.5 w-3.5" />}
        action={
          <Link
            to="/tasks"
            className="flex items-center gap-1 rounded px-1.5 py-1 text-xs text-muted-foreground hover:text-foreground"
          >
            All tasks <ArrowRight className="h-3 w-3" />
          </Link>
        }
        bodyClassName="p-1.5"
      >
        {m.focus.length === 0 ? (
          <div className="flex items-center gap-2.5 px-2.5 py-6 text-sm text-muted-foreground">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-section-plan-soft text-section-plan">
              <ListChecks className="h-3.5 w-3.5" />
            </span>
            Nothing is due today. Open a task and give it a date when you're ready.
          </div>
        ) : (
          <div className="space-y-px">
            {m.focus.slice(0, 14).map((item) => (
              <FocusRow key={`${item.kind}-${item.id}`} item={item} />
            ))}
            {m.focus.length > 14 && (
              <p className="px-2.5 pt-2 text-xs text-muted-foreground">
                +{m.focus.length - 14} more in tasks and reminders
              </p>
            )}
          </div>
        )}
      </Panel>
    ),

    week: (
      <Panel
        title="Next seven days"
        hue="capture"
        icon={<Bell className="h-3.5 w-3.5" />}
        action={
          <Link
            to="/reminders"
            className="rounded px-1.5 py-1 text-xs text-muted-foreground hover:text-foreground"
          >
            Reminders
          </Link>
        }
        bodyClassName="p-1.5"
      >
        {m.upcomingReminders.length === 0 && m.upcomingTasks.length === 0 ? (
          <p className="px-2.5 py-6 text-sm text-muted-foreground">
            The week is clear. Nothing is scheduled.
          </p>
        ) : (
          <div className="space-y-px">
            {m.upcomingReminders.map((r) => (
              <div key={r.id} className="row">
                <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                  <Bell className="h-3.5 w-3.5 text-muted-foreground" />
                </span>
                <Link to="/reminders" className="min-w-0 flex-1 truncate text-sm hover:underline">
                  {r.title}
                </Link>
                <span className="tabular shrink-0 text-[11px] text-muted-foreground">
                  {formatDateTime(r.remindAt)}
                </span>
              </div>
            ))}
            {m.upcomingTasks.map((task) => (
              <div key={task.id} className="row">
                <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                  <ListChecks className="h-3.5 w-3.5 text-section-plan" />
                </span>
                <Link to="/tasks" className="min-w-0 flex-1 truncate text-sm hover:underline">
                  {task.title}
                </Link>
                <span className="tabular shrink-0 text-[11px] text-muted-foreground">
                  {formatDate(task.dueDate ?? t)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Panel>
    ),

    pipeline: (
      <Panel
        title="Tool pipeline"
        hue="capture"
        icon={<Wrench className="h-3.5 w-3.5" />}
        action={
          <Link
            to="/tools"
            className="rounded px-1.5 py-1 text-xs text-muted-foreground hover:text-foreground"
          >
            Open board
          </Link>
        }
        bodyClassName="p-3"
      >
        {m.activeTools.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No tools tracked yet. Add one when you start evaluating something.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="flex h-2.5 overflow-hidden rounded-full bg-muted">
              {TOOL_STATUSES.map((s) => {
                const n = m.activeTools.filter((x) => x.status === s.value).length;
                if (!n) return null;
                return (
                  <div
                    key={s.value}
                    style={{
                      width: `${(n / m.activeTools.length) * 100}%`,
                      background: `var(--status-${s.value})`,
                    }}
                    title={`${s.label}: ${n}`}
                  />
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
              {TOOL_STATUSES.map((s) => {
                const n = m.activeTools.filter((x) => x.status === s.value).length;
                if (!n) return null;
                return (
                  <span
                    key={s.value}
                    className="flex items-center gap-1.5 text-[11px] text-muted-foreground"
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ background: `var(--status-${s.value})` }}
                    />
                    <span className="truncate">{s.label}</span>
                    <span className="tabular ml-auto font-medium text-foreground">{n}</span>
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </Panel>
    ),

    recentLinks: (
      <Panel
        title="Recently saved"
        hue="capture"
        icon={<Link2 className="h-3.5 w-3.5" />}
        action={
          <Link
            to="/links"
            className="flex items-center gap-1 rounded px-1.5 py-1 text-xs text-muted-foreground hover:text-foreground"
          >
            All links <ArrowRight className="h-3 w-3" />
          </Link>
        }
        bodyClassName="p-1.5"
      >
        {m.recentLinks.length === 0 ? (
          <p className="px-2.5 py-6 text-sm text-muted-foreground">No links saved yet.</p>
        ) : (
          <div className="space-y-px">
            {m.recentLinks.map((l) => (
              <button
                key={l.id}
                onClick={() => {
                  useStore
                    .getState()
                    .updateLink(l.id, { visits: l.visits + 1, lastVisitedAt: new Date().toISOString() });
                  openUrl(l.url);
                }}
                className={cn("row w-full text-left")}
              >
                {faviconUrl(l.url) ? (
                  <img
                    src={faviconUrl(l.url, 32) ?? undefined}
                    alt=""
                    className="h-4 w-4 shrink-0 rounded-sm"
                    onError={(e) => {
                      (e.target as HTMLImageElement).style.visibility = "hidden";
                    }}
                  />
                ) : (
                  <Link2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{l.title}</span>
                <span className="hidden min-w-0 max-w-[40%] truncate font-mono text-[11px] text-muted-foreground sm:block">
                  {displayUrl(l.url)}
                </span>
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  {relativeTime(l.createdAt)}
                </span>
              </button>
            ))}
          </div>
        )}
      </Panel>
    ),

    recentNotes: (
      <Panel
        title="Recently written"
        hue="write"
        icon={<StickyNote className="h-3.5 w-3.5" />}
        action={
          <Link
            to="/notes"
            className="flex items-center gap-1 rounded px-1.5 py-1 text-xs text-muted-foreground hover:text-foreground"
          >
            All notes <ArrowRight className="h-3 w-3" />
          </Link>
        }
        bodyClassName="p-1.5"
      >
        {m.recentNotes.length === 0 ? (
          <p className="px-2.5 py-6 text-sm text-muted-foreground">
            Nothing written yet. Capture a thought with Quick add → New note.
          </p>
        ) : (
          <div className="space-y-px">
            {m.recentNotes.map((n) => (
              <Link key={n.id} to="/notes" className="row">
                <FileText className="h-4 w-4 shrink-0 text-section-write" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{n.title}</span>
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  {relativeTime(n.updatedAt)}
                </span>
              </Link>
            ))}
          </div>
        )}
      </Panel>
    ),

    inbox:
      m.staleInbox.length > 0 ? (
        <Panel
          title="Inbox to sort"
          hue="curate"
          icon={<AlertTriangle className="h-3.5 w-3.5" />}
          action={
            <Link to="/links" className="rounded px-1.5 py-1 text-xs text-muted-foreground hover:text-foreground">
              Review links
            </Link>
          }
          bodyClassName="p-1.5"
        >
          <div className="space-y-px">
            {m.staleInbox.map((link) => (
              <div key={link.id} className="row">
                <Link2 className="h-4 w-4 shrink-0 text-section-curate" />
                <Link to="/links" className="min-w-0 flex-1 truncate text-sm hover:underline">
                  {link.title}
                </Link>
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  {relativeTime(link.updatedAt)}
                </span>
              </div>
            ))}
          </div>
        </Panel>
      ) : null,

    habits:
      data.habits.filter((h) => !h.archivedAt).length > 0 ? (
        <Panel title="Habits today" hue="plan" icon={<Activity className="h-3.5 w-3.5" />} bodyClassName="p-1.5">
          <div className="space-y-px">
            {data.habits.filter((h) => !h.archivedAt).map((h) => {
              const done = h.checks.some((c) => c.date === t && c.done);
              return (
                <button key={h.id} onClick={() => toggleHabitCheck(h.id, t)} className="row w-full text-left">
                  <span className={cn("flex h-4 w-4 shrink-0 items-center justify-center rounded border", done ? "bg-success border-success text-background" : "border-border")}>
                    {done ? "✓" : ""}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm">{h.name}</span>
                </button>
              );
            })}
          </div>
        </Panel>
      ) : null,
  };

  const hiddenWidgets = layout.filter((w) => !w.visible);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Today"
        description={`${formatDate(t)} — ${summary}`}
        actions={
          <>
            <button
              className={customize ? btnPrimary : btnSecondary}
              onClick={() => setCustomize((v) => !v)}
              aria-pressed={customize}
            >
              <SlidersHorizontal className="h-4 w-4" /> {customize ? "Done" : "Customize"}
            </button>
            <button className={btnSecondary} onClick={() => setLinkOpen(true)}>
              <Link2 className="h-4 w-4" /> Save link
            </button>
            <button className={btnPrimary} onClick={() => setToolOpen(true)}>
              <Wrench className="h-4 w-4" /> Add tool
            </button>
          </>
        }
      />

      <SectionMap counts={counts} />

      <div className="panel p-3">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Needs you across sections</p>
        <div className="flex flex-wrap gap-2">
          {m.inboxLinkCount > 0 && (
            <Link to="/inbox" className="rounded-full border border-border px-2.5 py-1 text-xs hover:bg-muted">
              Capture: {m.inboxLinkCount} inbox links
            </Link>
          )}
          {m.ideaToolCount > 0 && (
            <Link to="/inbox" className="rounded-full border border-border px-2.5 py-1 text-xs hover:bg-muted">
              Capture: {m.ideaToolCount} idea tools
            </Link>
          )}
          {m.overdueTasks.length > 0 && (
            <Link to="/tasks" className="rounded-full border border-border px-2.5 py-1 text-xs hover:bg-muted">
              Plan: {m.overdueTasks.length} overdue tasks
            </Link>
          )}
          {m.overdueReminderCount > 0 && (
            <Link to="/reminders" className="rounded-full border border-border px-2.5 py-1 text-xs hover:bg-muted">
              Plan: {m.overdueReminderCount} overdue reminders
            </Link>
          )}
          {m.untaggedNoteCount > 0 && (
            <Link to="/notes" className="rounded-full border border-border px-2.5 py-1 text-xs hover:bg-muted">
              Write: {m.untaggedNoteCount} untagged notes
            </Link>
          )}
        </div>
      </div>

      {customize && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border bg-card px-3 py-2 text-xs">
          <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="font-medium">Customizing dashboard</span>
          <span className="text-muted-foreground">
            {reorder === "drag" ? "Drag a card to move it." : "Use the arrows to move a card."}
          </span>
          <div className="ml-auto flex flex-wrap gap-2">
            <button className={btnSecondary} onClick={resetLayout}>
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
            <button className={btnPrimary} onClick={() => setCustomize(false)}>
              Done
            </button>
          </div>
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {layout.filter((w) => w.visible).map((w) => {
          const node = widgetNodes[w.id];
          if (!node) return null;
          const index = layout.findIndex((x) => x.id === w.id);
          const title = DASHBOARD_WIDGETS.find((x) => x.id === w.id)?.title ?? w.id;
          return (
            <div
              key={w.id}
              draggable={customize && reorder === "drag"}
              onDragStart={onDragStart(w.id)}
              onDragOver={onDragOver}
              onDrop={onDrop(w.id)}
              className={customize ? "rounded-xl border border-dashed border-border p-1.5" : undefined}
            >
              {customize && (
                <div className="mb-1.5 flex items-center gap-1 px-1 text-xs">
                  {reorder === "drag" && (
                    <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-muted-foreground" aria-hidden="true" />
                  )}
                  <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
                  {reorder === "buttons" && (
                    <>
                      <button
                        className={btnIcon}
                        onClick={() => move(w.id, -1)}
                        disabled={index === 0}
                        title="Move up"
                        aria-label={`Move ${title} up`}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        className={btnIcon}
                        onClick={() => move(w.id, 1)}
                        disabled={index === layout.length - 1}
                        title="Move down"
                        aria-label={`Move ${title} down`}
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    className={btnIcon}
                    onClick={() => toggleVisible(w.id)}
                    title="Hide widget"
                    aria-label={`Hide ${title}`}
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              {node}
            </div>
          );
        })}
      </div>

      {customize && hiddenWidgets.length > 0 && (
        <div className="panel p-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Hidden widgets
          </p>
          <div className="flex flex-wrap gap-2">
            {hiddenWidgets.map((w) => (
              <button key={w.id} className={btnSecondary} onClick={() => toggleVisible(w.id)}>
                <Eye className="h-3.5 w-3.5" />
                {DASHBOARD_WIDGETS.find((x) => x.id === w.id)?.title ?? w.id}
              </button>
            ))}
          </div>
        </div>
      )}

      <LinkDialog open={linkOpen} onOpenChange={setLinkOpen} />
      <ToolDialog open={toolOpen} onOpenChange={setToolOpen} />
    </div>
  );
}
