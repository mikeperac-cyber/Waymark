import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import {
  createRouter,
  createRoute,
  createRootRoute,
  createHashHistory,
  RouterProvider,
  Outlet,
  HeadContent,
} from "@tanstack/react-router";
import { Toaster } from "sonner";
import { AppShell } from "@/components/shell";
import { Dashboard } from "@/routes/index";
import { LinksPage } from "@/routes/links";
import { SearchPage } from "@/routes/search";
import "@/styles.css";
import { pageHead } from "@/lib/page-head";
import { installErrorReporting } from "@/lib/diagnostics";

if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}

const ToolsPage = lazy(() => import("@/routes/tools").then((m) => ({ default: m.ToolsPage })));
const ToolPage = lazy(() => import("@/routes/tools.$toolId").then((m) => ({ default: m.ToolPage })));
const ToolsComparePage = lazy(() =>
  import("@/routes/tools.compare").then((m) => ({ default: m.ToolsComparePage })),
);
const TasksPage = lazy(() => import("@/routes/tasks").then((m) => ({ default: m.TasksPage })));
const NotesPage = lazy(() => import("@/routes/notes").then((m) => ({ default: m.NotesPage })));
const DocsPage = lazy(() => import("@/routes/docs").then((m) => ({ default: m.DocsPage })));
const JournalPage = lazy(() => import("@/routes/journal").then((m) => ({ default: m.JournalPage })));
const RemindersPage = lazy(() =>
  import("@/routes/reminders").then((m) => ({ default: m.RemindersPage })),
);
const MatchPage = lazy(() => import("@/routes/match").then((m) => ({ default: m.MatchPage })));
const BoardPage = lazy(() => import("@/routes/board").then((m) => ({ default: m.BoardPage })));
const FocusPage = lazy(() => import("@/routes/focus").then((m) => ({ default: m.FocusPage })));
const ReviewPage = lazy(() => import("@/routes/review").then((m) => ({ default: m.ReviewPage })));
const TagsPage = lazy(() => import("@/routes/tags").then((m) => ({ default: m.TagsPage })));
const ArchivePage = lazy(() => import("@/routes/archive").then((m) => ({ default: m.ArchivePage })));
const SettingsPage = lazy(() =>
  import("@/routes/settings").then((m) => ({ default: m.SettingsPage })),
);
const EisenhowerPage = lazy(() =>
  import("@/routes/eisenhower").then((m) => ({ default: m.EisenhowerPage })),
);
const DependencyGraphPage = lazy(() =>
  import("@/components/dependency-graph").then((m) => ({ default: m.DependencyGraphPage })),
);
const SavedViewsPage = lazy(() =>
  import("@/routes/saved-views").then((m) => ({ default: m.SavedViewsPage })),
);
const CalendarPage = lazy(() => import("@/routes/calendar").then((m) => ({ default: m.CalendarPage })));
const HabitsPage = lazy(() => import("@/routes/habits").then((m) => ({ default: m.HabitsPage })));
const AIPage = lazy(() => import("@/routes/ai").then((m) => ({ default: m.AIPage })));
const InboxPage = lazy(() => import("@/routes/inbox").then((m) => ({ default: m.InboxPage })));
const SectionPage = lazy(() => import("@/routes/section.$sectionId").then((m) => ({ default: m.SectionPage })));
const AutomationPage = lazy(() => import("@/routes/automation").then((m) => ({ default: m.AutomationPage })));
const HistoryPage = lazy(() => import("@/routes/history").then((m) => ({ default: m.HistoryPage })));
const CapturePage = lazy(() => import("@/routes/capture").then((m) => ({ default: m.CapturePage })));


const root = createRootRoute({
  component: () => (
    <>
      <HeadContent />
      <AppShell>
        <Suspense fallback={null}>
          <Outlet />
        </Suspense>
      </AppShell>
      <Toaster richColors />
    </>
  ),
});

const toolsLayout = createRoute({
  getParentRoute: () => root,
  path: "tools",
  component: () => <Outlet />,
});

export const routeTree = root.addChildren([
  createRoute({
    getParentRoute: () => root,
    path: "/",
    component: Dashboard,
    head: () => pageHead("Dashboard", "Your personal Waymark workspace."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "inbox",
    component: InboxPage,
    head: () => pageHead("Inbox & Triage", "Everything captured but not yet sorted."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "links",
    component: LinksPage,
    head: () => pageHead("Links", "Your personal Waymark workspace."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "search",
    component: SearchPage,
    head: () => pageHead("Search", "Search across all of your Waymark data."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "tasks",
    component: TasksPage,
    head: () => pageHead("Tasks", "Your personal Waymark workspace."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "board",
    component: BoardPage,
    head: () => pageHead("Task board", "Plan your week at a glance."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "eisenhower",
    component: EisenhowerPage,
    head: () => pageHead("Eisenhower Matrix", "Prioritise tasks by urgency and importance."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "dependencies",
    component: DependencyGraphPage,
    head: () => pageHead("Task Dependency Graph", "Visualise task order and blockers."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "saved-views",
    component: SavedViewsPage,
    head: () => pageHead("Saved Views", "Quick-apply your most-used search filters."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "tags",
    component: TagsPage,
    head: () => pageHead("Tags", "Your personal Waymark workspace."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "notes",
    component: NotesPage,
    head: () => pageHead("Notes", "Your personal Waymark workspace."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "docs",
    component: DocsPage,
    head: () => pageHead("Documents", "Your personal Waymark workspace."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "reminders",
    component: RemindersPage,
    head: () => pageHead("Reminders", "Your personal Waymark workspace."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "match",
    component: MatchPage,
    head: () => pageHead("Match & Merge", "Your personal Waymark workspace."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "archive",
    component: ArchivePage,
    head: () => pageHead("Archive", "Your personal Waymark workspace."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "settings",
    component: SettingsPage,
    head: () => pageHead("Settings", "Your personal Waymark workspace."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "automation",
    component: AutomationPage,
    head: () => pageHead("Automation", "Rules that keep your workspace tidy."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "history",
    component: HistoryPage,
    head: () => pageHead("Version history", "Snapshots saved when items are edited."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "capture",
    component: CapturePage,
    head: () => pageHead("Capture", "Capture shared content into Waymark."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "focus",
    component: FocusPage,
    head: () => pageHead("Focus Mode", "Pomodoro timer for deep work."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "journal",
    component: JournalPage,
    head: () => pageHead("Daily Journal", "One entry per day — mood, thoughts, tags."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "review",
    component: ReviewPage,
    head: () => pageHead("Weekly Review", "Workspace insights and progress at a glance."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "calendar",
    component: CalendarPage,
    head: () => pageHead("Calendar", "Tasks and reminders by day."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "habits",
    component: HabitsPage,
    head: () => pageHead("Habits", "Daily check-ins and streaks."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "ai",
    component: AIPage,
    head: () => pageHead("AI Studio", "Ten premium AI features on your own provider key."),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "section/$sectionId",
    component: SectionPage,
    head: () => pageHead("Section", "Your personal Waymark workspace."),
  }),
  toolsLayout.addChildren([
    createRoute({
      getParentRoute: () => toolsLayout,
      path: "/",
      component: ToolsPage,
      head: () => pageHead("Tools", "Evaluate, adopt and manage your personal toolkit."),
    }),
    createRoute({
      getParentRoute: () => toolsLayout,
      path: "$toolId",
      component: ToolPage,
      head: () => pageHead("Tool planner", "Your personal Waymark workspace."),
    }),
    createRoute({
      getParentRoute: () => toolsLayout,
      path: "compare",
      component: ToolsComparePage,
      head: () => pageHead("Tool Comparison", "Side-by-side scoring to pick the right tool."),
    }),
  ]),
]);

export const router = createRouter({
  routeTree,
  history: createHashHistory(),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const target = document.getElementById("root");
installErrorReporting();
if (target) createRoot(target).render(<RouterProvider router={router} />);
