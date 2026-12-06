/**
 * Section registry — the single source of truth for "what lives where".
 *
 * The sidebar, the command palette and the dashboard all read this list, so a
 * page can never be added to one surface and forgotten in the others. Before
 * this existed the palette could not reach five of the app's routes.
 *
 * Each section owns one hue (see --section-* in styles.css). The hue is the
 * navigation aid: a person learns "orange means planning" once and then reads
 * the sidebar by colour instead of by text.
 */

export type SectionId = "overview" | "capture" | "plan" | "write" | "curate" | "system" | "focus" | "review" | "ai";

export type SectionRoute = {
  /** Router path, e.g. "/tasks". */
  to: string;
  label: string;
  /** Extra words the palette should match on. */
  keywords: string;
  /** Match this route exactly (used for the dashboard root). */
  exact?: boolean;
};

export type Section = {
  id: SectionId;
  label: string;
  /** One line of orientation, shown in the palette group heading. */
  hint: string;
  /** CSS custom property holding the section hue, tuned for the current scheme.
   *  Use this on paper/card surfaces (dashboard dots, palette chips). */
  hue: string;
  /** Hue tuned for the always-dark sidebar rail. Use inside the nav only. */
  railHue: string;
  /** Short sentence explaining what the section is for. */
  purpose: string;
  routes: SectionRoute[];
};

export const SECTIONS: Section[] = [
  {
    id: "overview",
    label: "Overview",
    hint: "Where everything stands right now",
    hue: "var(--section-plan)",
    railHue: "var(--section-plan-railed)",
    purpose: "One screen that answers what needs you today.",
    routes: [
      { to: "/", label: "Dashboard", keywords: "home today overview inbox", exact: true },
      { to: "/inbox", label: "Inbox & Triage", keywords: "triage sort capture unsorted backlog" },
    ],
  },
  {
    id: "capture",
    label: "Capture",
    hint: "What you saved and what you use",
    hue: "var(--section-capture)",
    railHue: "var(--section-capture-railed)",
    purpose: "Links you kept, and the tools you are actually trying.",
    routes: [
      { to: "/links", label: "Links", keywords: "bookmarks urls saved reads" },
      { to: "/tools", label: "Tools", keywords: "apps software evaluate adopt toolkit stack" },
      { to: "/capture", label: "Capture", keywords: "share target import url" },
    ],
  },
  {
    id: "plan",
    label: "Plan",
    hint: "What you committed to doing",
    hue: "var(--section-plan)",
    railHue: "var(--section-plan-railed)",
    purpose: "Tasks from capture to done, seen as a list, a board or a graph.",
    routes: [
      { to: "/tasks", label: "Tasks", keywords: "todo do doing open work items" },
      { to: "/board", label: "Task board", keywords: "kanban columns swimlanes status" },
      { to: "/eisenhower", label: "Eisenhower", keywords: "priority matrix urgent important quadrant" },
            { to: "/dependencies", label: "Dependencies", keywords: "blockers graph order critical path" },
      { to: "/calendar", label: "Calendar", keywords: "month schedule dates tasks reminders" },
      { to: "/reminders", label: "Reminders", keywords: "alarms due notifications schedule" },
    ],
  },
  {
    id: "write",
    label: "Write",
    hint: "What you are thinking through",
    hue: "var(--section-write)",
    railHue: "var(--section-write-railed)",
    purpose: "Notes for thinking, documents for keeping.",
    routes: [
      { to: "/notes", label: "Notes", keywords: "scratch quick jots markdown" },
      { to: "/docs", label: "Documents", keywords: "long form pages writing drafts" },
      { to: "/journal", label: "Daily Journal", keywords: "diary daily entry mood journaling" },
    ],
  },
  {
    id: "curate",
    label: "Curate",
    hint: "How you find things again",
    hue: "var(--section-curate)",
    railHue: "var(--section-curate-railed)",
    purpose: "Tags and saved searches, so nothing you captured gets lost.",
    routes: [
      { to: "/tags", label: "Tags", keywords: "labels taxonomy browse" },
      { to: "/saved-views", label: "Saved views", keywords: "filters presets search shortcuts" },
    ],
  },
  {
    id: "ai",
    label: "Intelligence",
    hint: "Bring-your-own-key AI, on your terms",
    hue: "var(--section-write)",
    railHue: "var(--section-write-railed)",
    purpose: "Ten AI features wired to your own provider key — nothing runs until you ask.",
    routes: [
      { to: "/ai", label: "AI Studio", keywords: "ai assistant copilot chat summarize tag plan digest write byok" },
    ],
  },
  {
    id: "system",
    label: "System",
    hint: "Upkeep",
    hue: "var(--section-system)",
    railHue: "var(--section-system-railed)",
    purpose: "Duplicates, the archive, and how Waymark is configured.",
    routes: [
      { to: "/match", label: "Match & Merge", keywords: "duplicates dedupe similar" },
      { to: "/automation", label: "Automation", keywords: "rules cleanup auto archive tag" },
      { to: "/history", label: "Version history", keywords: "snapshots restore edits" },
      { to: "/archive", label: "Archive", keywords: "trash old inactive hidden" },
      { to: "/settings", label: "Settings", keywords: "preferences theme accent backup sync" },
    ],
  },
  {
    id: "focus",
    label: "Focus",
    hint: "Deep work and timeboxing",
    hue: "var(--section-plan)",
    railHue: "var(--section-plan-railed)",
    purpose: "Pomodoro timer, task timeboxing, and distraction-free work sessions.",
        routes: [
      { to: "/focus", label: "Focus Mode", keywords: "pomodoro timer deep work timebox" },
      { to: "/habits", label: "Habits", keywords: "daily checkin streak routine" },
    ],
  },
  {
    id: "review",
    label: "Review",
    hint: "Insights and weekly review",
    hue: "var(--section-write)",
    railHue: "var(--section-write-railed)",
    purpose: "Weekly review, analytics, and progress insights across your workspace.",
    routes: [
      { to: "/review", label: "Weekly Review", keywords: "analytics stats review insights progress" },
    ],
  },
];

/** Every route the app can navigate to, in sidebar order. */
export const ALL_ROUTES: SectionRoute[] = SECTIONS.flatMap((s) => s.routes);

/** Look up the section that owns a pathname. Falls back to `system`. */
export function sectionForPath(pathname: string): Section {
  const clean = pathname.replace(/\/+$/, "") || "/";
  for (const section of SECTIONS) {
    for (const route of section.routes) {
      if (route.exact ? clean === route.to : clean === route.to || clean.startsWith(`${route.to}/`)) {
        return section;
      }
    }
  }
  return SECTIONS[SECTIONS.length - 1] as Section;
}
