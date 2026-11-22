import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Command } from "cmdk";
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
  Undo2,
  Minus,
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
} from "lucide-react";
import { useStore } from "@/lib/store";
import { findDuplicateLinks, findDuplicateTools, findDuplicateNotes } from "@/lib/matching";
import { isElectron, bridge, openUrl } from "@/lib/platform";
import { displayUrl } from "@/lib/url";
import { serializeWorkspace, downloadTextFile } from "@/lib/backup";
import { today, formatDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { LinkDialog, ToolDialog, TaskDialog, NoteDialog, ReminderDialog, DocDialog } from "./dialogs";
import { QuickCaptureOverlay } from "./quick-capture-overlay";
import { btnPrimary, btnSecondary, useDebounced } from "./common";
import { useReminderScheduler } from "@/hooks/use-reminder-scheduler";
import { useAutoBackup } from "@/hooks/use-auto-backup";
import { useClipboardMonitor } from "@/hooks/use-clipboard-monitor";
import { collectTags } from "@/lib/store";
import logo from "@/assets/logo.png";

type DialogKind = "link" | "tool" | "task" | "note" | "reminder" | "doc";

/* ---------- Electron title bar ---------- */

function TitleBar() {
  const [maximized, setMaximized] = useState(false);
  const closeToTray = useStore((s) => s.data.settings.closeToTray);
  const b = bridge();

  useEffect(() => {
    if (!b) return;
    void b.isMaximized().then(setMaximized);
    return b.onMaximizedChange(setMaximized);
  }, [b]);

  if (!b) return null;
  return (
    <div className="flex h-10 shrink-0 select-none items-center justify-between border-b border-sidebar-border bg-sidebar pl-3 text-sidebar-foreground">
      <div className="app-drag flex h-full items-center gap-2 text-xs font-semibold tracking-wide">
        <img src={logo} alt="" className="h-4 w-4 rounded-sm" />
        Waymark
      </div>
      {/* Keep controls outside the drag region and wrap bridge calls so React's
          click event is not sent through contextBridge as an argument. */}
      <div className="app-drag h-full flex-1" />
      <div className="app-no-drag flex h-full items-stretch" role="toolbar" aria-label="Window controls">
        <button
          type="button"
          onClick={() => b.minimize()}
          className="app-no-drag h-full w-12 text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring"
          title="Minimize"
          aria-label="Minimize Waymark"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => b.maximizeToggle()}
          className="app-no-drag h-full w-12 text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring"
          title={maximized ? "Restore" : "Maximize"}
          aria-label={maximized ? "Restore Waymark" : "Maximize Waymark"}
        >
          {maximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
        </button>
        <button
          type="button"
          onClick={() => b.close()}
          className="app-no-drag h-full w-12 text-sidebar-muted transition-colors hover:bg-destructive hover:text-destructive-foreground focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-destructive"
          title={closeToTray ? "Hide Waymark to the system tray" : "Close Waymark"}
          aria-label={closeToTray ? "Hide Waymark to the system tray" : "Close Waymark"}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

/* ---------- Sidebar ---------- */

function NavItem({
  to,
  exact,
  icon,
  label,
  count,
}: {
  to: string;
  exact?: boolean;
  icon: ReactNode;
  label: string;
  count?: number;
}) {
  return (
    <Link
      to={to}
      activeOptions={{ exact: exact ?? false }}
      className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
      activeProps={{ className: "bg-sidebar-accent text-sidebar-accent-foreground font-medium" }}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {typeof count === "number" && count > 0 && (
        <span className="font-mono text-[11px] text-sidebar-muted">{count}</span>
      )}
    </Link>
  );
}

function Sidebar({
  onSearch,
  onQuickAdd,
}: {
  onSearch: () => void;
  onQuickAdd: (k: DialogKind) => void;
}) {
  const data = useStore((s) => s.data);
  const [addOpen, setAddOpen] = useState(false);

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

  const tagCount = useMemo(() => collectTags(data).length, [data]);

  const counts = useMemo(() => {
    let links = 0;
    let tools = 0;
    let tasks = 0;
    let reminders = 0;
    let notes = 0;
    let docs = 0;
    let archived = 0;

    for (const l of data.links) {
      if (l.archivedAt) archived++;
      else links++;
    }
    for (const t of data.tools) {
      if (t.archivedAt) archived++;
      else tools++;
    }
    for (const t of data.tasks) {
      if (t.archivedAt) archived++;
      else if (t.status !== "done") tasks++;
    }
    for (const r of data.reminders) {
      if (r.archivedAt) archived++;
      else if (!r.done) reminders++;
    }
    for (const n of data.notes) {
      if (n.archivedAt) archived++;
      else notes++;
    }
    for (const d of data.docs) {
      if (d.archivedAt) archived++;
      else docs++;
    }

    return { links, tools, tasks, reminders, notes, docs, archived };
  }, [data.links, data.tools, data.tasks, data.reminders, data.notes, data.docs]);

  const quickAdd: { kind: DialogKind; label: string; icon: ReactNode }[] = [
    { kind: "link", label: "New link", icon: <Link2 className="h-4 w-4" /> },
    { kind: "tool", label: "New tool", icon: <Wrench className="h-4 w-4" /> },
    { kind: "task", label: "New task", icon: <ListChecks className="h-4 w-4" /> },
    { kind: "reminder", label: "New reminder", icon: <Bell className="h-4 w-4" /> },
    { kind: "note", label: "New note", icon: <StickyNote className="h-4 w-4" /> },
    { kind: "doc", label: "New document", icon: <FileText className="h-4 w-4" /> },
  ];

  return (
    <aside className="flex w-56 shrink-0 flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex items-center gap-2.5 px-4 pb-2 pt-4">
        <img src={logo} alt="Waymark" className="h-7 w-7 rounded-md" />
        <div>
          <p className="font-display text-sm font-bold leading-tight">Waymark</p>
          <p className="text-[10px] text-sidebar-muted">{formatDate(today())}</p>
        </div>
      </div>

      <div className="relative px-3 py-2">
        <button
          onClick={() => setAddOpen((v) => !v)}
          className="flex w-full items-center justify-center gap-1.5 rounded-md bg-sidebar-primary px-3 py-1.5 text-sm font-medium text-sidebar-primary-foreground transition-colors hover:brightness-110"
        >
          <Plus className="h-4 w-4" />
          Quick add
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

      <button
        onClick={onSearch}
        className="mx-3 mb-2 flex items-center gap-2 rounded-md border border-sidebar-border px-2.5 py-1.5 text-sm text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
      >
        <Search className="h-3.5 w-3.5" />
        <span className="flex-1 text-left">Search…</span>
        <span className="sidebar-kbd">Ctrl K</span>
      </button>

      <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3">
        <NavItem to="/" exact icon={<LayoutDashboard className="h-4 w-4" />} label="Dashboard" />
        <NavItem to="/links" icon={<Link2 className="h-4 w-4" />} label="Links" count={counts.links} />
        <NavItem to="/tools" icon={<Wrench className="h-4 w-4" />} label="Tools" count={counts.tools} />
        <NavItem to="/tasks" icon={<ListChecks className="h-4 w-4" />} label="Tasks" count={counts.tasks} />
        <NavItem
          to="/board"
          icon={<Columns3 className="h-4 w-4" />}
          label="Task board"
        />
        <NavItem
          to="/eisenhower"
          icon={<Grid3x3 className="h-4 w-4" />}
          label="Eisenhower"
        />
        <NavItem
          to="/dependencies"
          icon={<GitBranch className="h-4 w-4" />}
          label="Dependencies"
        />
        <NavItem
          to="/reminders"
          icon={<Bell className="h-4 w-4" />}
          label="Reminders"
          count={counts.reminders}
        />
        <NavItem
          to="/notes"
          icon={<StickyNote className="h-4 w-4" />}
          label="Notes"
          count={counts.notes}
        />
        <NavItem
          to="/docs"
          icon={<FileText className="h-4 w-4" />}
          label="Documents"
          count={counts.docs}
        />
        <NavItem to="/tags" icon={<TagsIcon className="h-4 w-4" />} label="Tags" count={tagCount} />
        <NavItem to="/saved-views" icon={<Bookmark className="h-4 w-4" />} label="Saved Views" />
        <div className="my-2 border-t border-sidebar-border" />
        <NavItem
          to="/match"
          icon={<GitMerge className="h-4 w-4" />}
          label="Match & Merge"
          count={dupCount}
        />
        <NavItem
          to="/archive"
          icon={<Archive className="h-4 w-4" />}
          label="Archive"
          count={counts.archived}
        />
      </nav>

      <div className="space-y-0.5 border-t border-sidebar-border p-3">
        <button
          onClick={() => {
            if (useStore.getState().canUndo()) {
              useStore.getState().undo();
              toast("Undone");
            }
          }}
          className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          <Undo2 className="h-4 w-4" />
          <span className="flex-1 text-left">Undo</span>
          <span className="sidebar-kbd">Ctrl Z</span>
        </button>
        <NavItem to="/settings" icon={<SettingsIcon className="h-4 w-4" />} label="Settings" />
      </div>
    </aside>
  );
}

/* ---------- Command palette ---------- */

function Palette({
  open,
  onOpenChange,
  openDialog,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  openDialog: (k: DialogKind) => void;
}) {
  const navigate = useNavigate();
  const data = useStore((s) => s.data);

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
            </Command.Group>

            <Command.Group heading={<span className="eyebrow px-2.5">Go to</span>}>
              {[
                ["/", "Dashboard"],
                ["/links", "Links"],
                ["/tools", "Tools"],
                ["/tasks", "Tasks"],
                ["/reminders", "Reminders"],
                ["/notes", "Notes"],
                ["/docs", "Documents"],
                ["/match", "Match & Merge"],
                ["/archive", "Archive"],
                ["/settings", "Settings"],
              ].map(([to, label]) => (
                <Command.Item
                  key={to}
                  value={`go to ${label}`}
                  onSelect={() => {
                    if (to) go(to);
                  }}
                  className={itemCls}
                >
                  <LayoutDashboard className="h-4 w-4 text-muted-foreground" /> {label}
                </Command.Item>
              ))}
            </Command.Group>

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

export function AppShell({ children }: { children: ReactNode }) {
  const hydrated = useStore((s) => s.hydrated);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [pendingUrl, setPendingUrl] = useState<string | undefined>();

  useReminderScheduler();
  useAutoBackup();
  useClipboardMonitor();

  useEffect(() => {
    useStore.getState().hydrate();
    const b = bridge();
    const settings = useStore.getState().data.settings;
    b?.setCloseToTray(settings.closeToTray);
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
  const theme = useStore((s) => s.data.settings.theme);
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
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const b = bridge();
    if (!b) return;
    return b.onOpenUrl((url) => {
      setPendingUrl(url);
      setDialog("link");
    });
  }, []);

  if (!hydrated) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <img src={logo} alt="Waymark" className="h-12 w-12 animate-pulse rounded-xl" />
      </div>
    );
  }

  const closeDialog = (o: boolean) => {
    if (!o) {
      setDialog(null);
      setPendingUrl(undefined);
    }
  };

  return (
    <div className="flex h-screen flex-col bg-background">
      {isElectron() && <TitleBar />}
      <div className="flex min-h-0 flex-1">
        <Sidebar onSearch={() => setPaletteOpen(true)} onQuickAdd={setDialog} />
        <main className="min-w-0 flex-1 overflow-y-auto">
          <div className={cn("mx-auto max-w-6xl px-6 py-6")}>{children}</div>
        </main>
      </div>

      <Palette open={paletteOpen} onOpenChange={setPaletteOpen} openDialog={setDialog} />

      <QuickCaptureOverlay />

      <RecoveryDialog />

      <LinkDialog open={dialog === "link"} onOpenChange={closeDialog} defaultUrl={pendingUrl} />
      <ToolDialog open={dialog === "tool"} onOpenChange={closeDialog} />
      <TaskDialog open={dialog === "task"} onOpenChange={closeDialog} />
      <NoteDialog open={dialog === "note"} onOpenChange={closeDialog} />
      <ReminderDialog open={dialog === "reminder"} onOpenChange={closeDialog} />
      <DocDialog open={dialog === "doc"} onOpenChange={closeDialog} />
    </div>
  );
}
