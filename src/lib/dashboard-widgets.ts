/**
 * Dashboard widget registry.
 *
 * The dashboard renders whatever this list says, so a widget can never be
 * reordered out of nothing or saved with an id the page does not understand.
 * Saving a layout is pure data (`settings.dashboardLayout`); rendering is
 * derived, which keeps a corrupt or stale layout harmless.
 */

export type DashboardWidgetId =
  | "today"
  | "week"
  | "pipeline"
  | "recentLinks"
  | "recentNotes"
  | "inbox"
  | "habits";

export type DashboardWidgetState = { id: DashboardWidgetId; visible: boolean };

export const DASHBOARD_WIDGETS: {
  id: DashboardWidgetId;
  title: string;
  defaultVisible: boolean;
}[] = [
  { id: "today", title: "Needs you today", defaultVisible: true },
  { id: "week", title: "Next seven days", defaultVisible: true },
  { id: "pipeline", title: "Tool pipeline", defaultVisible: true },
  { id: "recentLinks", title: "Recently saved", defaultVisible: true },
  { id: "recentNotes", title: "Recently written", defaultVisible: true },
  { id: "inbox", title: "Inbox to sort", defaultVisible: true },
  { id: "habits", title: "Habits today", defaultVisible: true },
];

const KNOWN = new Set<string>(DASHBOARD_WIDGETS.map((w) => w.id));

/**
 * Turn a saved layout into the exact widget list to render: keep known ids in
 * their saved order, drop duplicates and unknowns, then append widgets added
 * after the layout was saved so new cards are never invisible by default.
 */
export function normalizeDashboardLayout(
  saved?: { id: string; visible: boolean }[] | undefined,
): DashboardWidgetState[] {
  const seen = new Set<string>();
  const out: DashboardWidgetState[] = [];
  for (const entry of saved ?? []) {
    // Reads a persisted file, so a missing entry is possible even though the
    // type says otherwise; unknown ids are dropped before they are trusted.
    if (!entry || !KNOWN.has(entry.id) || seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.push({ id: entry.id as DashboardWidgetId, visible: entry.visible !== false });
  }
  for (const widget of DASHBOARD_WIDGETS) {
    if (!seen.has(widget.id)) out.push({ id: widget.id, visible: widget.defaultVisible });
  }
  return out;
}
