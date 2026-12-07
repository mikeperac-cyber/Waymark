import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { Command } from "cmdk";
import { AI_PALETTE_VERBS } from "@/lib/ai/features";
import { getActiveEditor, subscribeActiveEditor, type ActiveEditor } from "@/lib/ai/active-editor";
import { parseDeepLink } from "@/lib/protocol";
import * as Dialog from "@radix-ui/react-dialog";
import { toast } from "sonner";
import {
  LayoutDashboard,
  Link2,
  Wrench,
  ListChecks,
  Bell,
  StickyNote,
  GitMerge,
  Archive,
  Settings as SettingsIcon,
  Search,
  Plus,
  Clock,
  Timer,
  Calendar,
  Activity,
  BarChart3,
  Globe,
  Undo2,
  Minus,
  Minimize2,
  Square,
  Copy,
  X,
  Star,
  Download,
  Tags as TagsIcon,
  Columns3,
  Zap,
  FileText,
  Grid3x3,
  Bookmark,
  GitBranch,
  Sidebar as SidebarIcon,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  CircleHelp,
  Info,
  Keyboard,
  ShieldCheck,
  Sparkles,
  Rows3,
} from "lucide-react";
import { useStore } from "@/lib/store";
import { verifyPassword } from "@/lib/app-lock";
import { SECTIONS, sectionForPath, ALL_ROUTES } from "@/lib/sections";
import { findDuplicateLinks, findDuplicateTools, findDuplicateNotes } from "@/lib/matching";
import { isElectron, bridge, openUrl } from "@/lib/platform";
import { displayUrl } from "@/lib/url";
import { serializeWorkspace, downloadTextFile } from "@/lib/backup";
import { today, formatDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { LinkDialog, ToolDialog, TaskDialog, NoteDialog, ReminderDialog, DocDialog } from "./dialogs";
import { QuickCaptureOverlay } from "./quick-capture-overlay";
import { ItemPeek } from "./item-peek";
import { btnPrimary, btnSecondary, btnGhost, useDebounced, Modal } from "./common";
import { useReminderScheduler } from "@/hooks/use-reminder-scheduler";
import { useAutoBackup } from "@/hooks/use-auto-backup";
import { useClipboardMonitor } from "@/hooks/use-clipboard-monitor";
import { collectTags } from "@/lib/store";
import { workspaceCounts } from "@/lib/workspace-counts";
import { useSavedViews, recordViewUse } from "@/lib/saved-views";
import { loadRecentItems, subscribeRecentItems, type RecentItem } from "@/lib/recent-items";
import { runUnifiedSearch } from "@/lib/search";
import logo from "@/assets/logo.png";

type DialogKind = "link" | "tool" | "task" | "note" | "reminder" | "doc";

/* ---------- Electron title bar ---------- */

function TitleBar({ onToggleSidebar }: { onToggleSidebar: () => void }) {
  const [maximized, setMaximized] = useState(false);
  const closeToTray = useStore((s) => s.data.settings.closeToTray);
  const sidebarMode = useStore((s) => s.data.settings.sidebarMode);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const sectionMatch = pathname.match(/^\/section\/([^/]+)/);
  const sectionHue = (sectionMatch
    ? (SECTIONS.find((s) => s.id === sectionMatch[1]) ?? sectionForPath(pathname.replace(/\/+$/, "") || "/"))
    : sectionForPath(pathname.replace(/\/+$/, "") || "/")
  ).railHue;
  const toggleSidebarMode = useStore((s) => s.toggleSidebarMode);
  const b = bridge();

  useEffect(() => {
    if (!b) return;
    void b.isMaximized().then(setMaximized);
    return b.onMaximizedChange(setMaximized);
  }, [b]);

  if (!b) return null;

  const sidebarLabels = {
    expanded: "Collapse sidebar",
    collapsed: "Expand sidebar",
    hidden: "Show sidebar",
  };
  const sidebarIcons = {
    expanded: <SidebarIcon className="h-4 w-4" />,
    collapsed: <ChevronRight className="h-4 w-4" />,
    hidden: <ChevronLeft className="h-4 w-4" />,
  };
  // The buttons are block-level, so the icon would sit at the left edge of
  // each 40px hit area. Centre it so glyph, hover highlight and click target
  // line up.
  const windowBtn =
    "app-no-drag inline-flex h-full w-10 shrink-0 items-center justify-center text-sidebar-muted transition-colors focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring";
  const windowBtnHover = "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground";

  return (
    <div
      className="flex h-10 shrink-0 select-none items-center justify-between border-b bg-sidebar pl-3 text-sidebar-foreground"
      style={{ borderColor: sectionHue, borderBottomWidth: 2 }}
    >
      <div className="app-drag flex h-full items-center gap-2 text-xs font-semibold tracking-wide">
        <img src={logo} alt="" className="h-4 w-4 rounded-sm" />
        Waymark
      </div>
      {/* Spacer pushes window controls to the right edge; app-drag lets the
          whole bar move the window. */}
      <div className="app-drag h-full flex-1" />
      <div className="app-no-drag flex h-full items-stretch gap-1" role="toolbar" aria-label="Window controls">
        <button
          type="button"
          onClick={() => onToggleSidebar()}
          className={`${windowBtn} ${windowBtnHover}`}
          title={sidebarLabels[sidebarMode]}
          aria-label={sidebarLabels[sidebarMode]}
        >
          {sidebarIcons[sidebarMode]}
        </button>
        <button
          type="button"
          onClick={() => b.minimize()}
          className={`${windowBtn} ${windowBtnHover}`}
          title="Minimize"
          aria-label="Minimize Waymark"
        >
          <Minus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => b.maximizeToggle()}
          className={`${windowBtn} ${windowBtnHover}`}
          title={maximized ? "Restore" : "Maximize"}
          aria-label={maximized ? "Restore Waymark" : "Maximize Waymark"}
        >
          {maximized ? <Copy className="h-4 w-4" /> : <Square className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => b.close()}
          className={`${windowBtn} hover:bg-destructive hover:text-destructive-foreground focus-visible:ring-destructive`}
          title={closeToTray ? "Hide Waymark to the system tray" : "Close Waymark"}
          aria-label={closeToTray ? "Hide Waymark to the system tray" : "Close Waymark"}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

/* ---------- Sidebar ---------- */

/** Icons keyed by route. Kept literal so the nav can be driven by the registry. */
export const NAV_ICON: Record<string, ReactNode> = {
  "/": <LayoutDashboard className="h-4 w-4" />,
  "/links": <Link2 className="h-4 w-4" />,
  "/tools": <Wrench className="h-4 w-4" />,
  "/tasks": <ListChecks className="h-4 w-4" />,
  "/board": <Columns3 className="h-4 w-4" />,
  "/eisenhower": <Grid3x3 className="h-4 w-4" />,
  "/dependencies": <GitBranch className="h-4 w-4" />,
  "/reminders": <Bell className="h-4 w-4" />,
  "/notes": <StickyNote className="h-4 w-4" />,
  "/docs": <FileText className="h-4 w-4" />,
  "/tags": <TagsIcon className="h-4 w-4" />,
  "/saved-views": <Bookmark className="h-4 w-4" />,
  "/match": <GitMerge className="h-4 w-4" />,
  "/archive": <Archive className="h-4 w-4" />,
  "/settings": <SettingsIcon className="h-4 w-4" />,
    "/capture": <Download className="h-4 w-4" />,
  "/focus": <Timer className="h-4 w-4" />,
  "/calendar": <Calendar className="h-4 w-4" />,
  "/habits": <Activity className="h-4 w-4" />,
  "/journal": <Calendar className="h-4 w-4" />,
  "/review": <BarChart3 className="h-4 w-4" />,
  "/ai": <Sparkles className="h-4 w-4" />,
};

function NavItem({
  to,
  exact,
  hue,
  label,
  count,
  urgent,
  collapsed,
  pinned,
  onTogglePin,
}: {
  to: string;
  exact?: boolean | undefined;
  hue: string;
  label: string;
  count?: number | undefined;
  urgent?: number | undefined;
  collapsed?: boolean;
  pinned?: boolean;
  onTogglePin?: () => void;
}) {
  // Derive the active state from the router rather than Link's activeProps.
  // activeProps only merges a className in this TanStack version: passing a
  // data-attribute there silently does nothing, which left every item
  // unhighlighted. Matching here also lets us set aria-current, which the
  // navigation previously lacked entirely.
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const clean = pathname.replace(/\/+$/, "") || "/";
  const active = exact ? clean === to : clean === to || clean.startsWith(to.endsWith("/") ? to : `${to}/`);

  return (
    <span className={cn("relative block", collapsed && "group")}>
      <Link
        to={to}
        style={{ "--nav-hue": hue } as CSSProperties}
        className={cn("nav-item", collapsed ? "justify-center" : "")}
        data-active={active ? "true" : undefined}
        aria-current={active ? "page" : undefined}
      >
        <span className="nav-icon relative flex shrink-0 items-center">
          {NAV_ICON[to]}
          {collapsed && (urgent ?? 0) > 0 && (
            <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-destructive" aria-hidden="true" />
          )}
        </span>
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {typeof urgent === "number" && urgent > 0 && (
              <span className="nav-count nav-count-urgent" title={`${urgent} overdue`}>{urgent}</span>
            )}
            {typeof count === "number" && count > 0 && !(typeof urgent === "number" && urgent > 0) && (
              <span className="nav-count">{count}</span>
            )}
            {onTogglePin && (
              <button
                type="button"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); onTogglePin(); }}
                className={cn(
                  "ml-1 flex h-5 w-5 shrink-0 items-center justify-center rounded text-sidebar-muted opacity-0 transition-opacity hover:text-warning group-hover:opacity-100",
                  pinned && "opacity-100 text-warning",
                )}
                title={pinned ? "Unpin from sidebar" : "Pin to sidebar"}
                aria-label={pinned ? `Unpin ${label}` : `Pin ${label}`}
                aria-pressed={pinned}
              >
                <Star className={cn("h-3 w-3", pinned && "fill-current")} />
              </button>
            )}
          </>
        )}
      </Link>
      {collapsed && (
        <span
          role="tooltip"
          className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 -translate-y-1/2 whitespace-nowrap rounded-md border border-sidebar-border bg-popover px-2 py-1 text-xs font-medium text-popover-foreground opacity-0 shadow-lift transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
        >
          {label}
          {typeof urgent === "number" && urgent > 0 && (
            <span className="ml-1.5 font-mono text-[10px] text-destructive">{urgent} overdue</span>
          )}
          {typeof count === "number" && count > 0 && !(typeof urgent === "number" && urgent > 0) && (
            <span className="ml-1.5 font-mono text-[10px] text-muted-foreground">{count}</span>
          )}
        </span>
      )}
    </span>
  );
}

const RECENT_ROUTE: Record<string, string> = {
  tool: "/tools/$toolId",
  task: "/tasks",
  note: "/notes",
  reminder: "/reminders",
  doc: "/docs",
  link: "/links",
};

function Sidebar({
  onSearch,
  onQuickAdd,
  sidebarMode,
  zen,
  onToggleZen,
  onNavigate,
}: {
  onSearch: () => void;
  onQuickAdd: (k: DialogKind) => void;
  sidebarMode: "expanded" | "collapsed" | "hidden";
  zen?: boolean;
  onToggleZen?: () => void;
  onNavigate?: () => void;
}) {
  const data = useStore((s) => s.data);
  // Live focus session. Select the badge value, not the session object: the
  // timer rewrites elapsedSeconds every second and the sidebar need not
  // re-render for that.
  const activeFocus = useStore((s) =>
    s.focusSession?.status === "running" || s.focusSession?.status === "paused" ? 1 : 0,
  );
  const [addOpen, setAddOpen] = useState(false);
  const [compactNav, setCompactNav] = useState(() => {
    try {
      return localStorage.getItem("waymark.sidebarDensity") === "compact";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("waymark.sidebarDensity", compactNav ? "compact" : "comfortable");
    } catch {
      // ignore
    }
  }, [compactNav]);
  const navigate = useNavigate();
  const setSearchQuery = useStore((s) => s.setSearchQuery);
  const pinnedViews = useSavedViews().filter((v) => v.pinned);
  const recentItems = useSyncExternalStore(subscribeRecentItems, loadRecentItems, loadRecentItems);

  // Debounce the O(n²) dedupe scans so rapid edits don't recompute per keystroke.
  const dupLinks = useDebounced(data.links, 1000);
  const dupTools = useDebounced(data.tools, 1000);
  const dupNotes = useDebounced(data.notes, 1000);
  const dupDismissed = useDebounced(data.dismissedMatches, 1000);
  const dupCount = useMemo(
    () =>
      findDuplicateLinks(dupLinks, dupDismissed).length +
      findDuplicateTools(dupTools, dupDismissed).length +
      findDuplicateNotes(dupNotes, dupDismissed).length,
    [dupLinks, dupTools, dupNotes, dupDismissed],
  );

  // One pass over the workspace, keyed by route, so every nav item can show a
  // live count without each one re-scanning the store.
  const counts = useMemo<Record<string, number>>(() => {
    const base = workspaceCounts(data);
    return {
      ...base,
      "/match": dupCount,
      // Only completed sessions are persisted, so the live one comes from the
      // store selector above; it reads 1 while a session runs or is paused.
      "/focus": activeFocus,
    };
  }, [data, dupCount, activeFocus]);

  const urgentCounts = useMemo<Record<string, number>>(() => {
    const todayStr = today();
    let tasksOverdue = 0;
    let remindersOverdue = 0;
    const inboxLinks = data.links.filter((l) => !l.archivedAt && l.status === "inbox").length;
    const ideaTools = data.tools.filter((t) => !t.archivedAt && t.status === "idea").length;
    for (const t of data.tasks) {
      if (t.archivedAt || t.status === "done") continue;
      if (t.dueDate && t.dueDate < todayStr) tasksOverdue++;
    }
    for (const r of data.reminders) {
      if (r.archivedAt || r.done) continue;
      if (r.remindAt && r.remindAt.slice(0, 10) < todayStr) remindersOverdue++;
    }
    return {
      "/tasks": tasksOverdue,
      "/board": tasksOverdue,
      "/eisenhower": tasksOverdue,
      "/dependencies": tasksOverdue,
      "/reminders": remindersOverdue,
      "/links": inboxLinks,
      "/tools": ideaTools,
      "/inbox": inboxLinks + ideaTools,
    };
  }, [data]);

  const quickAdd: { kind: DialogKind; label: string; icon: ReactNode }[] = [
    { kind: "link", label: "New link", icon: <Link2 className="h-4 w-4" /> },
    { kind: "tool", label: "New tool", icon: <Wrench className="h-4 w-4" /> },
    { kind: "task", label: "New task", icon: <ListChecks className="h-4 w-4" /> },
    { kind: "reminder", label: "New reminder", icon: <Bell className="h-4 w-4" /> },
    { kind: "note", label: "New note", icon: <StickyNote className="h-4 w-4" /> },
    { kind: "doc", label: "New document", icon: <FileText className="h-4 w-4" /> },
  ];

  const [peek, setPeek] = useState(false);
  const peekTimer = useRef<number | null>(null);
  useEffect(() => {
    setPeek(false);
  }, [sidebarMode]);
  const collapsed = sidebarMode === "collapsed" && !peek;

  // Resizable expanded width, persisted.
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem("waymark.sidebar.width"));
      return Number.isFinite(v) && v >= 200 && v <= 420 ? v : 240;
    } catch {
      return 240;
    }
  });
  const resizingRef = useRef(false);
  const widthRef = useRef(sidebarWidth);
  useEffect(() => { widthRef.current = sidebarWidth; }, [sidebarWidth]);

  // Pinned nav routes.
  const [pinnedRoutes, setPinnedRoutes] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("waymark.nav.pinned") ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  const togglePin = (route: string) =>
    setPinnedRoutes((prev) => {
      const next = prev.includes(route) ? prev.filter((x) => x !== route) : [...prev, route];
      try {
        localStorage.setItem("waymark.nav.pinned", JSON.stringify(next));
      } catch {}
      return next;
    });

  const widthCls = collapsed ? "w-16" : "";

  const handleEnter = () => {
    if (sidebarMode !== "collapsed") return;
    if (peekTimer.current) window.clearTimeout(peekTimer.current);
    setPeek(true);
  };
  const handleLeave = () => {
    if (peekTimer.current) window.clearTimeout(peekTimer.current);
    peekTimer.current = window.setTimeout(() => setPeek(false), 160);
  };

  const navRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    try {
      const saved = Number(localStorage.getItem("waymark.nav.scroll"));
      if (Number.isFinite(saved)) el.scrollTop = saved;
    } catch {}
    const onScroll = () => {
      try {
        localStorage.setItem("waymark.nav.scroll", String(el.scrollTop));
      } catch {}
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  // Folded nav groups are a per-viewer convenience; storage may be unavailable.
  const [folded, setFolded] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem("waymark.nav.folded") ?? "[]") as string[]);
    } catch {
      return new Set();
    }
  });
  const toggleGroup = (id: string) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      try {
        localStorage.setItem("waymark.nav.folded", JSON.stringify([...next]));
      } catch {}
      return next;
    });
  const pathname = useRouterState({ select: (s) => s.location.pathname }).replace(/\/+$/, "") || "/";
  // Context-aware primary action: the section you are in decides what "add"
  // means, so the most common creation is one click away.
  const PRIMARY_BY_SECTION: Record<string, DialogKind> = {
    capture: "link",
    plan: "task",
    write: "note",
    curate: "note",
    focus: "task",
    review: "task",
    ai: "note",
    overview: "task",
    system: "task",
  };
  const primaryKind: DialogKind = PRIMARY_BY_SECTION[sectionForPath(pathname).id] ?? "task";
  const primaryMeta = quickAdd.find((q) => q.kind === primaryKind) ?? quickAdd[0]!;
  const isActive = (to: string, exact?: boolean) =>
    exact ? pathname === to : pathname === to || pathname.startsWith(to.endsWith("/") ? to : `${to}/`);

  if (sidebarMode === "hidden") return null;
  if (zen) return null;

  return (
    <aside
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
      className={cn("relative flex shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground", widthCls)}
      style={{ width: collapsed ? undefined : sidebarWidth }}
    >
      <div className="flex items-center gap-2.5 px-4 pb-3 pt-4">
        <img src={logo} alt="Waymark" className="h-7 w-7 rounded-md" />
        {!collapsed && (
          <div className="min-w-0">
            <p className="font-display text-sm font-bold leading-tight">Waymark</p>
            <p className="tabular truncate text-[10px] text-sidebar-muted">{formatDate(today())}</p>
          </div>
        )}
      </div>

      {!collapsed && (
        <>
          {/* One control row: the primary action plus search, at different weights
              so neither competes. The old layout stacked two full-width rows. */}
          <div className="relative flex items-stretch gap-1.5 px-3 pb-3">
        <button
          onClick={() => onQuickAdd(primaryKind)}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-sidebar-primary px-3 py-1.5 text-sm font-medium text-sidebar-primary-foreground transition-[filter] hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          {primaryMeta.icon}
          {primaryMeta.label}
        </button>
        <button
          onClick={() => setAddOpen((v) => !v)}
          aria-expanded={addOpen}
          aria-label="More add options"
          title="More add options"
          className="flex w-9 items-center justify-center rounded-md border border-sidebar-border text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <Plus className="h-4 w-4" />
        </button>
        <button
          onClick={onSearch}
          title="Search everything (Ctrl K)"
          aria-label="Search everything"
          className="flex w-9 items-center justify-center rounded-md border border-sidebar-border text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <Search className="h-4 w-4" />
        </button>
        {addOpen && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setAddOpen(false)} />
            <div className="absolute left-3 right-3 top-full z-40 mt-1 overflow-hidden rounded-md border border-sidebar-border bg-popover py-1 text-popover-foreground shadow-lift">
              {quickAdd.map((q) => (
                <button
                  key={q.kind}
                  onClick={() => {
                    setAddOpen(false);
                    onQuickAdd(q.kind);
                  }}
                  className="flex w-full items-center gap-2.5 px-3 py-1.5 text-sm hover:bg-muted"
                >
                  {q.icon}
                  {q.label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
        </>
      )}

      {collapsed && (
        <div className="relative flex flex-col items-center gap-1.5 px-2 pb-3">
          <button
            onClick={() => setAddOpen((v) => !v)}
            aria-expanded={addOpen}
            title="Quick add"
            aria-label="Quick add"
            className="flex h-9 w-9 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground transition-[filter] hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            onClick={onSearch}
            title="Search everything (Ctrl K)"
            aria-label="Search everything"
            className="flex h-9 w-9 items-center justify-center rounded-md border border-sidebar-border text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            <Search className="h-4 w-4" />
          </button>
          {addOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setAddOpen(false)} />
              <div className="absolute left-2 top-full z-40 mt-1 w-44 overflow-hidden rounded-md border border-sidebar-border bg-popover py-1 text-popover-foreground shadow-lift">
                {quickAdd.map((q) => (
                  <button
                    key={q.kind}
                    onClick={() => {
                      setAddOpen(false);
                      onQuickAdd(q.kind);
                    }}
                    className="flex w-full items-center gap-2.5 px-3 py-1.5 text-sm hover:bg-muted"
                  >
                    {q.icon}
                    {q.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      <nav
        ref={navRef as React.RefObject<HTMLElement>}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("a")) onNavigate?.();
        }}
        className={cn("min-h-0 flex-1 overflow-y-auto px-3 pb-3", compactNav && "sidebar-compact")}
        aria-label="Primary navigation"
        onKeyDown={(e) => {
          const items = Array.from(
            e.currentTarget.querySelectorAll<HTMLElement>("a.nav-item, button.nav-item"),
          );
          const idx = items.indexOf(document.activeElement as HTMLElement);
          if (e.key === "ArrowDown") {
            e.preventDefault();
            items[Math.min(items.length - 1, idx + 1)]?.focus();
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            items[Math.max(0, idx - 1)]?.focus();
          } else if (e.key === "Home") {
            e.preventDefault();
            items[0]?.focus();
          } else if (e.key === "End") {
            e.preventDefault();
            items[items.length - 1]?.focus();
          }
        }}
      >
        {SECTIONS.map((section) => {
          // A folded group still shows the page you are on, so you never lose your place.
          const isFolded = !collapsed && folded.has(section.id);
          const routes = isFolded ? section.routes.filter((r) => isActive(r.to, r.exact)) : section.routes;
          return (
          <div key={section.id} className="mb-3 last:mb-0">
            {!collapsed && (
              <div className="nav-section nav-section-toggle flex w-full items-center" style={{ "--nav-hue": section.railHue } as CSSProperties}>
                <button
                  type="button"
                  onClick={() => {
                    let target = `/section/${section.id}`;
                    try {
                      const stored = localStorage.getItem(`waymark.sectionLast.${section.id}`);
                      if (stored) target = stored;
                    } catch {}
                    void navigate({ to: target });
                  }}
                  className="flex flex-1 items-center gap-1.5 rounded-sm text-left hover:underline"
                  title={`Open ${section.label} overview`}
                >
                  <span className="nav-section-dot" />
                  {section.label}
                </button>
                {isFolded && section.routes.length > routes.length && (
                  <span className="nav-count ml-1">{section.routes.length - routes.length}</span>
                )}
                <button
                  type="button"
                  onClick={() => toggleGroup(section.id)}
                  aria-expanded={!isFolded}
                  title={isFolded ? `Show ${section.label}` : `Hide ${section.label}`}
                  className="ml-auto rounded-sm p-0.5 hover:bg-sidebar-accent"
                >
                  <ChevronDown className={cn("nav-section-chevron h-3 w-3 opacity-80", isFolded && "-rotate-90")} />
                </button>
              </div>
            )}
            <div className="space-y-px">
              {routes.map((route) => (
                <NavItem
                  key={route.to}
                  to={route.to}
                  exact={route.exact}
                  hue={section.railHue}
                  label={route.label}
                  count={counts[route.to]}
                  urgent={urgentCounts[route.to]}
                  collapsed={collapsed}
                  pinned={pinnedRoutes.includes(route.to)}
                  onTogglePin={() => togglePin(route.to)}
                />
              ))}
            </div>
          </div>
          );
        })}
        {!collapsed && pinnedRoutes.length > 0 && (
          <div className="mb-3">
            <div className="nav-section" style={{ "--nav-hue": "var(--section-plan-railed)" } as CSSProperties}>
              <span className="nav-section-dot" />
              Pinned
            </div>
            <div className="space-y-px">
              {pinnedRoutes.map((r) => {
                const route = ALL_ROUTES.find((x) => x.to === r);
                if (!route) return null;
                const section = SECTIONS.find((s) => s.routes.some((x) => x.to === r));
                return (
                  <Link
                    key={r}
                    to={r}
                    className="nav-item w-full"
                    style={{ "--nav-hue": section?.railHue ?? "var(--sidebar-muted)" } as CSSProperties}
                  >
                    <span className="nav-icon flex shrink-0 items-center">{NAV_ICON[r]}</span>
                    <span className="min-w-0 flex-1 truncate text-left">{route.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        )}
        {!collapsed && recentItems.length > 0 && (
          <div className="mb-3">
            <div className="nav-section" style={{ "--nav-hue": "var(--section-write-railed)" } as CSSProperties}>
              <span className="nav-section-dot" />
              Recent
            </div>
            <div className="space-y-px">
              {recentItems.slice(0, 5).map((item: RecentItem) => {
                const to = RECENT_ROUTE[item.type] ?? "/links";
                const params = item.type === "tool" ? { toolId: item.id } : undefined;
                return (
                  <Link
                    key={`${item.type}:${item.id}`}
                    to={to}
                    params={params}
                    className="nav-item w-full"
                    style={{ "--nav-hue": "var(--section-write-railed)" } as CSSProperties}
                  >
                    <span className="nav-icon flex shrink-0 items-center">{NAV_ICON[to] ?? <Clock className="h-4 w-4" />}</span>
                    <span className="min-w-0 flex-1 truncate text-left">{item.title}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        )}
        {!collapsed && pinnedViews.length > 0 && (
          <div className="mb-3">
            <div className="nav-section" style={{ "--nav-hue": "var(--section-curate-railed)" } as CSSProperties}>
              <span className="nav-section-dot" />
              Pinned views
            </div>
            <div className="space-y-px">
              {pinnedViews.map((view) => {
                const count = runUnifiedSearch({ q: view.q, scope: view.scope, tags: view.tags, sort: view.sort, limit: 1000, offset: 0 }, data).length;
                return (
                <button
                  key={view.id}
                  type="button"
                  className="nav-item w-full"
                  style={{ "--nav-hue": "var(--section-curate-railed)" } as CSSProperties}
                  title={`${view.name}${view.q ? ` · “${view.q}”` : ""}`}
                  onClick={() => {
                    setSearchQuery({ q: view.q, scope: view.scope, tags: view.tags, sort: view.sort });
                    recordViewUse(view.id);
                    void navigate({ to: "/search" });
                  }}
                >
                  <span className="nav-icon flex shrink-0 items-center">
                    <Bookmark className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-left">{view.name}</span>
                  {count > 0 && <span className="ml-auto font-mono text-[10px] text-muted-foreground">{count}</span>}
                </button>
                );
              })}
            </div>
          </div>
        )}
      </nav>

      {!collapsed && (
        <div className="border-t border-sidebar-border p-3 space-y-1">
          <p className="px-2.5 pb-1 font-mono text-[10px] text-sidebar-muted">
            AI: {useStore.getState().data.settings.ai?.enabled ? useStore.getState().data.settings.ai.providerId : "off"}
            {" · "}Last backup: {(() => { try { return localStorage.getItem("waymark.lastBackup") ?? "never"; } catch { return "never"; } })()}
          </p>
          <button
            onClick={() => setCompactNav((v) => !v)}
            className="nav-item w-full"
            title="Toggle sidebar density"
            aria-pressed={compactNav}
          >
            <span className="nav-icon flex shrink-0 items-center">
              <Rows3 className="h-4 w-4" />
            </span>
            <span className="flex-1 text-left">{compactNav ? "Comfortable spacing" : "Compact spacing"}</span>
          </button>
          <button
            onClick={() => onToggleZen?.()}
            className="nav-item w-full"
            style={{ "--nav-hue": "var(--sidebar-muted)" } as CSSProperties}
            title="Toggle zen mode (hide sidebar)"
          >
            <span className="nav-icon flex shrink-0 items-center">
              <Minimize2 className="h-4 w-4" />
            </span>
            <span className="flex-1 text-left">Zen mode</span>
            <span className="sidebar-kbd">Ctrl ⇧ Z</span>
          </button>
          <button
            onClick={() => {
              if (useStore.getState().canUndo()) {
                useStore.getState().undo();
                toast("Undone");
              }
            }}
            className="nav-item w-full"
            style={{ "--nav-hue": "var(--sidebar-muted)" } as CSSProperties}
          >
            <span className="nav-icon flex shrink-0 items-center">
              <Undo2 className="h-4 w-4" />
            </span>
            <span className="flex-1 text-left">Undo</span>
            <span className="sidebar-kbd">Ctrl Z</span>
          </button>
        </div>
      )}

      {collapsed && (
        <div className="border-t border-sidebar-border p-2 flex justify-center">
          <button
            onClick={() => {
              if (useStore.getState().canUndo()) {
                useStore.getState().undo();
                toast("Undone");
              }
            }}
            title="Undo (Ctrl Z)"
            aria-label="Undo"
            className="nav-item justify-center"
            style={{ "--nav-hue": "var(--sidebar-muted)" } as CSSProperties}
          >
            <span className="nav-icon flex shrink-0 items-center">
              <Undo2 className="h-4 w-4" />
            </span>
          </button>
        </div>
      )}
      {!collapsed && (
        <div
          className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-sidebar-accent/40"
          onMouseDown={(e) => {
            e.preventDefault();
            resizingRef.current = true;
            const startX = e.clientX;
            const startW = widthRef.current;
            const onMove = (ev: MouseEvent) => {
              const next = Math.min(420, Math.max(200, startW + (ev.clientX - startX)));
              widthRef.current = next;
              setSidebarWidth(next);
            };
            const onUp = () => {
              resizingRef.current = false;
              window.removeEventListener("mousemove", onMove);
              window.removeEventListener("mouseup", onUp);
              try {
                localStorage.setItem("waymark.sidebar.width", String(widthRef.current));
              } catch {}
            };
            window.addEventListener("mousemove", onMove);
            window.addEventListener("mouseup", onUp);
          }}
        />
      )}
    </aside>
  );
}

/* ---------- Command palette ---------- */

function Palette({
  open,
  onOpenChange,
  openDialog,
  onAbout,
  onShortcuts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  openDialog: (k: DialogKind) => void;
  onAbout: () => void;
  onShortcuts: () => void;
}) {
  const navigate = useNavigate();
  const data = useStore((s) => s.data);
  const [activeEditor, setActiveEditorState] = useState<ActiveEditor | null>(() => getActiveEditor());

  useEffect(() => subscribeActiveEditor(() => setActiveEditorState(getActiveEditor())), []);

  // Harden the overlay: Escape closes it and the workspace behind it must not
  // scroll. Before this, the palette was a bare div with no exit key.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onOpenChange(false);
      }
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onOpenChange]);

  // Computed as a plain value (not a hook) so the hook order never changes
  // between the closed and open states.
  const paletteRouteCounts = workspaceCounts(data);

  if (!open) return null;

  const go = (to: string) => {
    onOpenChange(false);
    void navigate({ to });
  };
  const act = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };

  const itemCls =
    "flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm aria-selected:bg-muted";

  const links = data.links.filter((l) => !l.archivedAt).slice(0, 50);
  const tools = data.tools.filter((t) => !t.archivedAt);
  const tasks = data.tasks.filter((t) => !t.archivedAt && t.status !== "done").slice(0, 30);
  const notes = data.notes.filter((n) => !n.archivedAt).slice(0, 30);

  return (
    <div
      className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={() => onOpenChange(false)}
    >
      <div
        className="mx-auto mt-[10vh] w-[calc(100vw-2rem)] max-w-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <Command className="surface overflow-hidden" label="Command palette" loop>
          <div className="flex items-center gap-2 border-b border-border px-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <Command.Input
              autoFocus
              placeholder="Search everything, or start something new…"
              className="h-11 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
            />
          </div>
          <Command.List className="max-h-[55vh] overflow-y-auto p-2">
            <Command.Empty className="py-8 text-center text-sm text-muted-foreground">
              Nothing matches that.
            </Command.Empty>

            <Command.Group heading={<span className="eyebrow px-2.5">Ask AI</span>}>
              {activeEditor &&
                ([
                  ["improve", "Rewrite the selection"],
                  ["continue", "Continue writing"],
                  ["title", "Suggest a title"],
                ] as const).map(([mode, label]) => (
                  <Command.Item
                    key={mode}
                    value={`ai editor ${label} ${activeEditor.label}`}
                    onSelect={() =>
                      act(() => {
                        activeEditor.run(mode);
                      })
                    }
                    className={itemCls}
                  >
                    <Zap className="h-4 w-4 text-muted-foreground" /> {label}
                    <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                      {activeEditor.label}
                    </span>
                  </Command.Item>
                ))}
              {AI_PALETTE_VERBS.map((verb) => (
                <Command.Item
                  key={verb.id}
                  value={`ai ${verb.label} ${verb.hint}`}
                  onSelect={() =>
                    act(() => {
                      // Deep link straight to the feature instead of the Studio home.
                      window.location.hash = `#/ai?feature=${verb.id}`;
                    })
                  }
                  className={itemCls}
                >
                  <Zap className="h-4 w-4 text-muted-foreground" /> {verb.label}
                </Command.Item>
              ))}
            </Command.Group>

            <Command.Group heading={<span className="eyebrow px-2.5">Do</span>}>
              <Command.Item
                value="new link save url"
                onSelect={() => act(() => openDialog("link"))}
                className={itemCls}
              >
                <Link2 className="h-4 w-4 text-muted-foreground" /> New link
              </Command.Item>
              <Command.Item
                value="new tool"
                onSelect={() => act(() => openDialog("tool"))}
                className={itemCls}
              >
                <Wrench className="h-4 w-4 text-muted-foreground" /> New tool
              </Command.Item>
              <Command.Item
                value="new task"
                onSelect={() => act(() => openDialog("task"))}
                className={itemCls}
              >
                <ListChecks className="h-4 w-4 text-muted-foreground" /> New task
              </Command.Item>
              <Command.Item
                value="new reminder alarm"
                onSelect={() => act(() => openDialog("reminder"))}
                className={itemCls}
              >
                <Bell className="h-4 w-4 text-muted-foreground" /> New reminder
              </Command.Item>
              <Command.Item
                value="new note write"
                onSelect={() => act(() => openDialog("note"))}
                className={itemCls}
              >
                <StickyNote className="h-4 w-4 text-muted-foreground" /> New note
              </Command.Item>
              <Command.Item
                value="new document write"
                onSelect={() => act(() => openDialog("doc"))}
                className={itemCls}
              >
                <FileText className="h-4 w-4 text-muted-foreground" /> New document
              </Command.Item>
              <Command.Item
                value="export backup download json"
                onSelect={() =>
                  act(() => {
                    downloadTextFile(
                      `waymark-backup-${today()}.json`,
                      serializeWorkspace(useStore.getState().data),
                    );
                    toast.success("Backup downloaded");
                  })
                }
                className={itemCls}
              >
                <Download className="h-4 w-4 text-muted-foreground" /> Export backup
              </Command.Item>
              <Command.Item
                value="archive completed tasks done cleanup"
                onSelect={() =>
                  act(() => {
                    const done = useStore
                      .getState()
                      .data.tasks.filter((task) => task.status === "done" && !task.archivedAt)
                      .map((task) => task.id);
                    if (!done.length) {
                      toast("No completed tasks to archive");
                      return;
                    }
                    useStore.getState().archiveItems("task", done);
                    toast.success(`Archived ${done.length} completed task${done.length === 1 ? "" : "s"}`);
                  })
                }
                className={itemCls}
              >
                <Archive className="h-4 w-4 text-muted-foreground" /> Archive completed tasks
              </Command.Item>
              <Command.Item
                value="mark inbox links active organize"
                onSelect={() =>
                  act(() => {
                    const inbox = useStore
                      .getState()
                      .data.links.filter((link) => link.status === "inbox" && !link.archivedAt)
                      .map((link) => link.id);
                    if (!inbox.length) {
                      toast("No inbox links to activate");
                      return;
                    }
                    useStore.getState().updateLinks(inbox, { status: "active" });
                    toast.success(`Activated ${inbox.length} link${inbox.length === 1 ? "" : "s"}`);
                  })
                }
                className={itemCls}
              >
                <Link2 className="h-4 w-4 text-muted-foreground" /> Mark inbox links active
              </Command.Item>
              <Command.Item
                value="workspace health verify backup settings"
                onSelect={() => go("/settings")}
                className={itemCls}
              >
                <ShieldCheck className="h-4 w-4 text-muted-foreground" /> Workspace health and backups
              </Command.Item>
              <Command.Item
                value="about waymark version info"
                onSelect={() => act(() => onAbout())}
                className={itemCls}
              >
                <Info className="h-4 w-4 text-muted-foreground" /> About Waymark
              </Command.Item>
              <Command.Item
                value="keyboard shortcuts hotkeys"
                onSelect={() => act(() => onShortcuts())}
                className={itemCls}
              >
                <Keyboard className="h-4 w-4 text-muted-foreground" /> Keyboard shortcuts
              </Command.Item>
            </Command.Group>

            {SECTIONS.map((section) => (
              <Command.Group
                key={section.id}
                heading={
                  <span className="flex items-center gap-1.5 px-2.5">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ background: section.hue }}
                    />
                    <span className="eyebrow">{section.label}</span>
                    <span className="ml-auto text-[10px] font-normal normal-case tracking-normal text-muted-foreground/70">
                      {section.hint}
                    </span>
                    {(() => {
                      const c = section.routes.reduce((a, r) => a + (paletteRouteCounts[r.to] ?? 0), 0);
                      return c > 0 ? (
                        <span className="ml-2 rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          {c}
                        </span>
                      ) : null;
                    })()}
                  </span>
                }
              >
                {section.routes.map((route) => (
                  <Command.Item
                    key={route.to}
                    value={`go to ${route.label} ${route.keywords}`}
                    onSelect={() => go(route.to)}
                    className={itemCls}
                  >
                    <span
                      className="flex shrink-0 items-center"
                      style={{ color: section.hue }}
                    >
                      {NAV_ICON[route.to]}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{route.label}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            ))}

            {links.length > 0 && (
              <Command.Group heading={<span className="eyebrow px-2.5">Links</span>}>
                {links.map((l) => (
                  <Command.Item
                    key={l.id}
                    value={`link ${l.title} ${l.url} ${l.tags.join(" ")}`}
                    onSelect={() =>
                      act(() => {
                        useStore
                          .getState()
                          .updateLink(l.id, { visits: l.visits + 1, lastVisitedAt: new Date().toISOString() });
                        openUrl(l.url);
                      })
                    }
                    className={itemCls}
                  >
                    {l.favorite ? (
                      <Star className="h-4 w-4 shrink-0 fill-warning text-warning" />
                    ) : (
                      <Link2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className="min-w-0 flex-1 truncate">{l.title}</span>
                    <span className="truncate font-mono text-[11px] text-muted-foreground">
                      {displayUrl(l.url)}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {tools.length > 0 && (
              <Command.Group heading={<span className="eyebrow px-2.5">Tools</span>}>
                {tools.map((t) => (
                  <Command.Item
                    key={t.id}
                    value={`tool ${t.name} ${t.category} ${t.tags.join(" ")}`}
                    onSelect={() => {
                      onOpenChange(false);
                      void navigate({ to: "/tools/$toolId", params: { toolId: t.id } });
                    }}
                    className={itemCls}
                  >
                    <Wrench className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{t.name}</span>
                    {t.category && (
                      <span className="text-[11px] text-muted-foreground">{t.category}</span>
                    )}
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {tasks.length > 0 && (
              <Command.Group heading={<span className="eyebrow px-2.5">Open tasks</span>}>
                {tasks.map((t) => (
                  <Command.Item
                    key={t.id}
                    value={`task ${t.title}`}
                    onSelect={() =>
                      act(() => {
                        useStore.getState().updateTask(t.id, { status: "done" });
                        toast.success("Task done");
                      })
                    }
                    className={itemCls}
                  >
                    <ListChecks className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{t.title}</span>
                    <span className="text-[11px] text-muted-foreground">mark done</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {notes.length > 0 && (
              <Command.Group heading={<span className="eyebrow px-2.5">Notes</span>}>
                {notes.map((n) => (
                  <Command.Item
                    key={n.id}
                    value={`note ${n.title} ${n.tags.join(" ")}`}
                    onSelect={() => go("/notes")}
                    className={itemCls}
                  >
                    <StickyNote className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{n.title}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </div>
    </div>
  );
}

/* ---------- Shell ---------- */

function RecoveryDialog() {
  const loadError = useStore((s) => s.loadError);
  const [restoring, setRestoring] = useState(false);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const canRestore = Boolean(bridge()?.listBackups);

  if (!loadError) return null;

  const restore = async () => {
    setRestoring(true);
    setRestoreFailed(false);
    const ok = await useStore.getState().restoreFromBackup();
    setRestoring(false);
    if (ok) toast.success("Workspace restored from the latest backup.");
    else setRestoreFailed(true);
  };

  return (
    <Dialog.Root open onOpenChange={() => {}}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/40 backdrop-blur-[2px]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 rounded-xl border border-border bg-card p-5 shadow-lift focus:outline-none"
        >
          <Dialog.Title className="font-display text-lg font-semibold">
            Waymark couldn't read your saved workspace
          </Dialog.Title>
          <p className="mt-2 text-sm text-muted-foreground">{loadError}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Nothing has been overwritten. Restore your latest automatic backup, or start with an empty
            workspace (the unreadable file will be replaced).
          </p>
          {restoreFailed && (
            <p className="mt-2 text-sm text-destructive">
              No readable backup was found. You can start fresh instead.
            </p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <button className={btnSecondary} onClick={() => useStore.getState().dismissLoadError()}>
              Start fresh
            </button>
            {canRestore && (
              <button className={btnPrimary} onClick={() => void restore()} disabled={restoring}>
                {restoring ? "Restoring…" : "Restore latest backup"}
              </button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function OnboardingTour({ onFinish }: { onFinish: () => void }) {
  const [step, setStep] = useState(0);
  const steps = [
    {
      title: "Your workspace, on this machine",
      body: "Waymark keeps links, tools, tasks, notes, reminders and documents locally. Nothing leaves unless you run an AI action with your own provider key.",
    },
    {
      title: "Navigate by colour",
      body: "The sidebar groups pages into sections, each with its own hue: capture, plan, write, curate, system. Learn the colours once and you can find any page by sight.",
    },
    {
      title: "Search and capture fast",
      body: "Ctrl+K searches everything. Ctrl+Shift+W (desktop) opens Quick Capture. Ctrl+B toggles the sidebar between expanded, collapsed and hidden.",
    },
    {
      title: "Track and review",
      body: "Habits, focus sessions and a weekly review help you see progress over time. You can revisit this tour any time from Settings.",
    },
  ];
  const last = step === steps.length - 1;
  return (
    <div className="space-y-4 text-sm">
      <div className="flex items-center gap-1.5">
        {steps.map((_, i) => (
          <span
            key={i}
            className={cn(
              "h-1.5 flex-1 rounded-full transition-colors",
              i <= step ? "bg-primary" : "bg-muted",
            )}
          />
        ))}
      </div>
      <h3 className="font-display text-base font-semibold">{steps[step]!.title}</h3>
      <p className="text-muted-foreground leading-relaxed">{steps[step]!.body}</p>
      <div className="flex items-center justify-between pt-2">
        <button
          className={btnGhost}
          onClick={() => setStep((s) => Math.max(0, s - 1))}
          disabled={step === 0}
        >
          Back
        </button>
        <button
          className={btnPrimary}
          onClick={() => (last ? onFinish() : setStep((s) => s + 1))}
        >
          {last ? "Get started" : "Next"}
        </button>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const hydrated = useStore((s) => s.hydrated);
  const onboarded = useStore((s) => s.data.onboarded);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [zen, setZen] = useState(false);
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [pendingUrl, setPendingUrl] = useState<string | undefined>();
  const [aboutOpen, setAboutOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const appLock = useStore((s) => s.data.settings.appLock ?? { enabled: false, passwordHash: null });
  const [locked, setLocked] = useState(Boolean(appLock.enabled && appLock.passwordHash));
  const [lockPassword, setLockPassword] = useState("");
  const [lockError, setLockError] = useState("");
  useEffect(() => {
    setLocked(Boolean(appLock.enabled && appLock.passwordHash));
  }, [appLock.enabled, appLock.passwordHash]);

  useEffect(() => {
    if (locked || !appLock.enabled || !appLock.passwordHash || !(appLock.autoLockMinutes ?? 0)) return;
    const minutes = appLock.autoLockMinutes ?? 0;
    let timer: number | undefined;
    const reset = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => setLocked(true), minutes * 60_000);
    };
    const events = ["mousemove", "keydown", "click", "scroll"];
    events.forEach((event) => window.addEventListener(event, reset, { passive: true }));
    reset();
    return () => {
      if (timer) window.clearTimeout(timer);
      events.forEach((event) => window.removeEventListener(event, reset));
    };
  }, [locked, appLock.enabled, appLock.passwordHash, appLock.autoLockMinutes]);

  // Wide surfaces get room to breathe; reading surfaces keep a sane measure.
  // One global max-width made the board cramped and the tags page adrift.
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const widePage = /^\/(board|dependencies|eisenhower|match)/.test(pathname);

  // A route change should start at the top of the page, not mid-scroll.
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
    try {
      const clean = pathname.replace(/\/+$/, "") || "/";
      const key = "waymark.nav.recents";
      const prev = JSON.parse(localStorage.getItem(key) ?? "[]") as string[];
      const next = [clean, ...prev.filter((p) => p !== clean)].slice(0, 5);
      localStorage.setItem(key, JSON.stringify(next));
      const sec = sectionForPath(clean);
      if (sec && sec.id !== "overview") {
        localStorage.setItem(`waymark.sectionLast.${sec.id}`, clean);
      }
    } catch {}
  }, [pathname]);

  useReminderScheduler();
  useAutoBackup();
  useClipboardMonitor();

  useEffect(() => {
    useStore.getState().hydrate();
    const b = bridge();
    const settings = useStore.getState().data.settings;
    b?.setCloseToTray(settings.closeToTray);
    // launchAtLogin is reconciled by the main process at startup (F13):
    // main re-registers the OS login item with the current execPath only
    // when it drifts from the persisted setting.
  }, []);

  // Register/unregister the desktop global hotkey with the setting
  const quickCaptureEnabled = useStore((s) => s.data.settings.quickCaptureEnabled);
  useEffect(() => {
    const b = bridge();
    if (!b?.setQuickCaptureEnabled) return;
    void b.setQuickCaptureEnabled(quickCaptureEnabled).then((registered) => {
      if (quickCaptureEnabled && !registered) {
        toast.error("Quick capture shortcut is unavailable", {
          description: "Ctrl+Shift+W may already be in use by another app.",
        });
      }
    });
    return () => {
      void b.setQuickCaptureEnabled?.(false);
    };
  }, [quickCaptureEnabled]);

  // Apply the colour theme (light / dark / follow OS) + accent colour
    const sidebarMode = useStore((s) => s.data.settings.sidebarMode);
  const storeToggleSidebar = useStore((s) => s.toggleSidebarMode);
  const theme = useStore((s) => s.data.settings.theme);

  // Transient, restorable auto-collapse for narrow windows: never persists, so
  // an explicit expand on a small window is respected until the window grows.
  const [narrow, setNarrow] = useState(() => window.innerWidth < 900);
  const [forceExpanded, setForceExpanded] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  useEffect(() => {
    const check = () => setNarrow(window.innerWidth < 900);
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);
  useEffect(() => {
    if (!narrow) setForceExpanded(false);
    if (!narrow) setDrawerOpen(false);
  }, [narrow]);
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);
  const autoCollapsed = narrow && sidebarMode === "expanded" && !forceExpanded;
  const effectiveSidebarMode = narrow ? "hidden" : (autoCollapsed ? "collapsed" : sidebarMode);
  const toggleSidebarMode = () => {
    if (narrow) {
      setDrawerOpen((v) => !v);
      return;
    }
    if (autoCollapsed) {
      setForceExpanded(true);
      return;
    }
    setForceExpanded(false);
    storeToggleSidebar();
  };
  const accent = useStore((s) => s.data.settings.accent);
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-accent", accent);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      root.classList.toggle("dark", theme === "dark" || (theme === "system" && mq.matches));
    };
    apply();
    if (theme !== "system") return;
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme, accent]);

  // React to quick-capture triggers from tray menu / global hotkey
  useEffect(() => {
    const b = bridge();
    if (!b?.onQuickCapture) return;
    return b.onQuickCapture(() => {
      useStore.getState().setCaptureOpen(true);
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "w") {
        e.preventDefault();
        if (useStore.getState().data.settings.quickCaptureEnabled) {
          useStore.getState().setCaptureOpen(true);
        }
        return;
      }
      if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) {
        const target = e.target as HTMLElement | null;
        if (target?.closest("input, textarea, select, [contenteditable]")) return;
        if (useStore.getState().canUndo()) {
          e.preventDefault();
          useStore.getState().undo();
          toast("Undone");
        }
      }
      if (mod && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebarMode();
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "z") {
        const target = e.target as HTMLElement | null;
        if (target?.closest("input, textarea, select, [contenteditable]")) return;
        e.preventDefault();
        setZen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const b = bridge();
    if (!b) return;
    return b.onOpenUrl((link) => {
      // A `waymark:add?url=…` deep link from the protocol handler carries the
      // URL to capture; a bare URL (command line / second instance) is already it.
      setPendingUrl(parseDeepLink(link) ?? link);
      setDialog("link");
    });
  }, []);

  useEffect(() => {
    if (hydrated && !onboarded) setOnboardingOpen(true);
  }, [hydrated, onboarded]);

  if (!hydrated) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <img src={logo} alt="Waymark" className="h-12 w-12 animate-pulse rounded-xl" />
      </div>
    );
  }

  if (locked) {
    return (
      <div className="flex h-screen items-center justify-center bg-background p-6">
        <div className="w-full max-w-sm space-y-4 rounded-xl border border-border bg-card p-6 shadow-lift">
          <h1 className="font-display text-xl font-semibold">Waymark is locked</h1>
          <p className="text-sm text-muted-foreground">Enter your app password to continue.</p>
          <input
            type="password"
            value={lockPassword}
            onChange={(e) => setLockPassword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                void (async () => {
                  if (await verifyPassword(lockPassword, appLock.passwordHash)) {
                    setLocked(false);
                    setLockPassword("");
                    setLockError("");
                  } else {
                    setLockError("Incorrect password");
                  }
                })();
              }
            }}
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
            autoFocus
          />
          {lockError && <p className="text-xs text-destructive">{lockError}</p>}
          <button
            className="w-full rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
            onClick={() => {
              void (async () => {
                if (await verifyPassword(lockPassword, appLock.passwordHash)) {
                  setLocked(false);
                  setLockPassword("");
                  setLockError("");
                } else {
                  setLockError("Incorrect password");
                }
              })();
            }}
          >
            Unlock
          </button>
        </div>
      </div>
    );
  }

  const closeDialog = (o: boolean) => {
    if (!o) {
      setDialog(null);
      setPendingUrl(undefined);
    }
  };

  // Section identity for the main surface: a thin top rule in the active
  // section's hue so "where am I" reads from the content, not just the header.
  const sectionMatch = pathname.match(/^\/section\/([^/]+)/);
  const activeSection = sectionMatch
    ? (SECTIONS.find((s) => s.id === sectionMatch[1]) ?? sectionForPath(pathname))
    : sectionForPath(pathname);
  const sectionHue = activeSection?.hue ?? "var(--signal)";

  return (
    <div className="flex h-screen flex-col bg-background">
      {isElectron() && <TitleBar onToggleSidebar={toggleSidebarMode} />}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-1.5 focus:text-sm focus:shadow-lift"
      >
        Skip to content
      </a>
      <div className="flex min-h-0 flex-1">
        <Sidebar
          onSearch={() => setPaletteOpen(true)}
          onQuickAdd={setDialog}
          sidebarMode={effectiveSidebarMode}
          zen={zen}
          onToggleZen={() => setZen((v) => !v)}
          onNavigate={() => setDrawerOpen(false)}
        />
        {narrow && drawerOpen && (
          <div className="fixed inset-0 z-40 bg-ink/40" onClick={() => setDrawerOpen(false)}>
            <div className="h-full w-64" onClick={(e) => e.stopPropagation()}>
              <Sidebar
                onSearch={() => setPaletteOpen(true)}
                onQuickAdd={setDialog}
                sidebarMode="expanded"
                zen={zen}
                onToggleZen={() => setZen((v) => !v)}
                onNavigate={() => setDrawerOpen(false)}
              />
            </div>
          </div>
        )}
        {zen && (
          <button
            type="button"
            onClick={() => setZen(false)}
            title="Exit zen mode"
            aria-label="Exit zen mode"
            className="fixed left-3 top-3 z-40 flex h-9 w-9 items-center justify-center rounded-md border border-border bg-card text-foreground shadow-lift transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <SidebarIcon className="h-4 w-4" />
          </button>
        )}
        {sidebarMode === "hidden" && !isElectron() && (
          <button
            type="button"
            onClick={toggleSidebarMode}
            title="Show sidebar (Ctrl B)"
            aria-label="Show sidebar"
            className="fixed left-3 top-3 z-40 flex h-9 w-9 items-center justify-center rounded-md border border-border bg-card text-foreground shadow-lift transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <SidebarIcon className="h-4 w-4" />
          </button>
        )}
        <main
          id="main-content"
          ref={mainRef}
          tabIndex={-1}
          data-section={activeSection?.id}
          style={{ "--main-hue": sectionHue } as CSSProperties}
          className={cn(
            "min-w-0 flex-1 overflow-y-auto",
            sidebarMode === "hidden" && "pl-0",
            sidebarMode === "collapsed" && "pl-4",
          )}
          role="main"
          aria-label={activeSection ? `${activeSection.label} section` : "Main content"}
        >
          <div
            className={cn(
              "mx-auto px-6 py-6",
              sidebarMode === "hidden" && "px-4",
              widePage ? "max-w-[110rem]" : "max-w-6xl",
            )}
          >
            {children}
          </div>
        </main>
      </div>

      <Palette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        openDialog={setDialog}
        onAbout={() => setAboutOpen(true)}
        onShortcuts={() => setShortcutsOpen(true)}
      />

      <QuickCaptureOverlay />

      <ItemPeek />

      <RecoveryDialog />

      <LinkDialog open={dialog === "link"} onOpenChange={closeDialog} defaultUrl={pendingUrl} />
      <ToolDialog open={dialog === "tool"} onOpenChange={closeDialog} />
      <TaskDialog open={dialog === "task"} onOpenChange={closeDialog} />
      <NoteDialog open={dialog === "note"} onOpenChange={closeDialog} />
      <ReminderDialog open={dialog === "reminder"} onOpenChange={closeDialog} />
      <DocDialog open={dialog === "doc"} onOpenChange={closeDialog} />

      <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      <Modal open={onboardingOpen} onOpenChange={setOnboardingOpen} title="Welcome to Waymark">
        <OnboardingTour
          onFinish={() => {
            useStore.getState().setOnboarded();
            setOnboardingOpen(false);
          }}
        />
      </Modal>
    </div>
  );
}

/* ---------- About dialog ---------- */

function AboutDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="About Waymark">
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <img src={logo} alt="" className="h-10 w-10 rounded-xl" />
          <div>
            <p className="font-display text-lg font-semibold">Waymark</p>
            <p className="text-xs text-muted-foreground">Personal offline workspace</p>
            <p className="text-xs text-muted-foreground">Version 1.0.0 · Built {new Date().toLocaleDateString()}</p>
          </div>
        </div>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Waymark keeps your links, tools, tasks, notes, reminders and documents on this machine.
          Nothing leaves it unless you run an AI action with your own provider key. Use Ctrl+B to
          collapse or hide the sidebar, Ctrl+K to open the command palette, and Ctrl+Shift+W for
          quick capture (desktop only).
        </p>
        <div className="mt-4 flex justify-end">
          <button className={btnPrimary} onClick={() => onOpenChange(false)}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------- Keyboard shortcuts dialog ---------- */

function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const shortcuts = [
    { key: "Ctrl K", label: "Command palette" },
    { key: "Ctrl B", label: "Toggle sidebar (expanded / collapsed / hidden)" },
    { key: "Ctrl Shift W", label: "Quick capture overlay (desktop only)" },
    { key: "Ctrl Z", label: "Undo (when not in a text field)" },
    { key: "Escape", label: "Close dialogs and overlays" },
  ];

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Keyboard shortcuts">
      <div className="space-y-3">
        {shortcuts.map((s) => (
          <div key={s.key} className="row">
            <span className="shrink-0 font-mono text-xs bg-secondary p-1 rounded">{s.key}</span>
            <span className="flex-1 text-sm">{s.label}</span>
          </div>
        ))}
        <p className="pt-2 text-xs text-muted-foreground">
          All shortcuts work app-wide. Some are Electron-only when running as the desktop app.
        </p>
        <div className="mt-4 flex justify-end">
          <button className={btnPrimary} onClick={() => onOpenChange(false)}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}
