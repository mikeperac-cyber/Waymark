import type { WorkspaceData } from "./types";

/**
 * Workspace format version and its forward migrations.
 *
 * Version 1 was the first shipped format; it had no habits, tool comparisons or
 * premium settings and some backups predate documents. Version 2 adds those
 * collections. Any file newer than this build is refused rather than coerced
 * down, because silently dropping fields is worse than asking for an update.
 */
export const WORKSPACE_VERSION = 2;

const CORE_COLLECTIONS = ["links", "tools", "tasks", "notes", "reminders", "docs"] as const;
const LATER_COLLECTIONS = ["focusSessions", "journalEntries", "toolComparisons", "habits"] as const;

interface Migration {
  to: number;
  label: string;
  apply(data: Record<string, unknown>): void;
}

function ensureArrays(data: Record<string, unknown>): void {
  for (const key of [...CORE_COLLECTIONS, ...LATER_COLLECTIONS]) {
    if (!Array.isArray(data[key])) data[key] = [];
  }
}

const MIGRATIONS: Migration[] = [
  {
    to: 1,
    label: "core collections",
    apply: (data) => {
      ensureArrays(data);
      if (!Array.isArray(data["dismissedMatches"])) data["dismissedMatches"] = [];
      if (typeof data["onboarded"] !== "boolean") data["onboarded"] = Boolean(data["onboarded"]);
    },
  },
  {
    to: 2,
    label: "habits, comparisons and focus sessions",
    apply: (data) => {
      ensureArrays(data);
      if (!Array.isArray(data["dismissedMatches"])) data["dismissedMatches"] = [];
    },
  },
];

export interface MigrationResult {
  data: WorkspaceData;
  /** Version found in the file (0 when the file carried no version). */
  from: number;
  to: number;
  /** Labels of the migrations that actually ran. */
  applied: string[];
}

export function migrateWorkspace(raw: unknown): MigrationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("That file does not look like a Waymark backup.");
  }
  const data = { ...(raw as Record<string, unknown>) };
  const version = data["version"];
  const from =
    typeof version === "number" && Number.isFinite(version) ? Math.max(0, Math.floor(version)) : 0;
  if (from > WORKSPACE_VERSION) {
    throw new Error(
      "This workspace was saved by a newer version of Waymark. Update Waymark before opening it.",
    );
  }
  const applied: string[] = [];
  for (const step of MIGRATIONS) {
    if (step.to <= from) continue;
    step.apply(data);
    applied.push(step.label);
  }
  data["version"] = WORKSPACE_VERSION;
  return { data: data as unknown as WorkspaceData, from, to: WORKSPACE_VERSION, applied };
}
