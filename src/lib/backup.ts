import type { WorkspaceData, LinkItem, Tool, Task, Note, Reminder, Doc, FocusSession, JournalEntry, ToolComparison, Habit } from "./types";
import { DEFAULT_SETTINGS, DEFAULT_PREMIUM_SETTINGS } from "./types";
import { WORKSPACE_VERSION, migrateWorkspace } from "./migrations";

export const BACKUP_VERSION = WORKSPACE_VERSION;

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

// Element-level shape guards: malformed entries are dropped here so they can
// never throw inside React render later (store.ts normalizers assume objects).
function guardList<T>(list: unknown, isValid: (v: Record<string, unknown>) => boolean): T[] {
  if (!Array.isArray(list)) return [];
  return list.filter((v) => isObj(v) && isValid(v)) as T[];
}

const hasId = (v: Record<string, unknown>) => typeof v["id"] === "string";
const validLink = (v: Record<string, unknown>) => hasId(v) && typeof v["url"] === "string";
const validTool = hasId;
const validTitle = (v: Record<string, unknown>) => hasId(v) && typeof v["title"] === "string";
const validReminder = (v: Record<string, unknown>) => hasId(v) && typeof v["remindAt"] === "string";
const validDoc = hasId;
const validHabit = hasId;

const COLLECTION_KEYS = ["links", "tools", "tasks", "notes", "reminders", "docs"] as const;

export function serializeWorkspace(data: WorkspaceData): string {
  return JSON.stringify({ app: "waymark", exportedAt: new Date().toISOString(), data }, null, 2);
}

/** Parse and validate a backup file. Throws with a friendly message on failure. */
export function parseBackup(text: string): WorkspaceData {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("That file is not valid JSON.");
  }
  const unwrapped = (raw as { data?: unknown })?.data ?? raw;
  if (!isObj(unwrapped)) throw new Error("That file does not look like a Waymark backup.");
  // A backup holds collections; a settings blob or arbitrary JSON does not.
  // (An empty workspace still carries empty arrays, so this stays valid.)
  if (!COLLECTION_KEYS.some((key) => Array.isArray(unwrapped[key]))) {
    throw new Error("That file does not look like a Waymark backup.");
  }
  // Version gate and forward migrations live in one place; a file newer than
  // this build is refused instead of being coerced down and losing fields.
  const { data: w } = migrateWorkspace(unwrapped);

  for (const key of COLLECTION_KEYS) {
    if (!Array.isArray(w[key])) throw new Error(`The backup is missing its ${key} list.`);
  }
  const links = guardList<LinkItem>(w.links, validLink);
  const tools = guardList<Tool>(w.tools, validTool);
  const tasks = guardList<Task>(w.tasks, validTitle);
  const notes = guardList<Note>(w.notes, validTitle);
  const reminders = guardList<Reminder>(w.reminders, validReminder);
  if (
    links.length !== (w.links as unknown[]).length ||
    tools.length !== (w.tools as unknown[]).length ||
    tasks.length !== (w.tasks as unknown[]).length ||
    notes.length !== (w.notes as unknown[]).length ||
    reminders.length !== (w.reminders as unknown[]).length
  ) {
    // Reject rather than silently import a partially-malformed collection.
    throw new Error("That file does not look like a Waymark backup.");
  }
  return {
    // Spread first so collections this build doesn't know about (e.g. from a
    // newer version's workspace.json) survive load + re-persist instead of
    // being silently dropped.
    ...w,
    version: WORKSPACE_VERSION,
    links,
    tools,
    tasks,
    notes,
    reminders,
    // Documents were introduced after the first backup format shipped.
    // Treat their absence as an empty collection so older backups remain valid.
    docs: guardList<Doc>(w.docs, validDoc),
    settings: {
      ...DEFAULT_SETTINGS,
      ...(w.settings ?? {}),
      premium: { ...DEFAULT_PREMIUM_SETTINGS, ...(w.settings?.premium ?? {}) },
    },
    focusSessions: guardList<FocusSession>(w.focusSessions, hasId),
    journalEntries: guardList<JournalEntry>(w.journalEntries, hasId),
    toolComparisons: guardList<ToolComparison>(w.toolComparisons, hasId),
    habits: guardList<Habit>(w.habits, validHabit),
    dismissedMatches: Array.isArray(w.dismissedMatches)
      ? w.dismissedMatches.filter((k): k is string => typeof k === "string")
      : [],
    onboarded: Boolean(w.onboarded),
  };
}

export function downloadTextFile(filename: string, text: string, type = "application/json"): void {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
