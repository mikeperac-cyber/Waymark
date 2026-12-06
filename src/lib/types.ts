export type ID = string;

export type ItemType = "link" | "tool" | "task" | "note" | "reminder" | "doc";

export type ParentType = "tool" | "link" | "task" | "doc";
export interface ParentRef {
  type: ParentType;
  id: ID;
}

export interface Timestamps {
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export type LinkStatus = "inbox" | "active" | "reference" | "done";

export interface LinkItem extends Timestamps {
  id: ID;
  url: string;
  title: string;
  description: string;
  tags: string[];
  status: LinkStatus;
  favorite: boolean;
  toolIds: ID[];
  visits: number;
  lastVisitedAt: string | null;
}

export type ToolStatus = "idea" | "evaluating" | "adopting" | "active" | "paused" | "retired";

export interface Step {
  id: ID;
  text: string;
  done: boolean;
  doneAt: string | null;
}

export interface Tool extends Timestamps {
  id: ID;
  name: string;
  url: string;
  description: string;
  category: string;
  tags: string[];
  status: ToolStatus;
  steps: Step[];
  rating: number;
  cost: string;
}

export type TaskStatus = "todo" | "doing" | "done";
export type Priority = "low" | "medium" | "high" | "urgent";
export type TaskRecurrence = "none" | "daily" | "weekdays" | "weekly" | "monthly";

export interface Task extends Timestamps {
  id: ID;
  title: string;
  details: string;
  status: TaskStatus;
  priority: Priority;
  /** Local calendar date, yyyy-MM-dd */
  dueDate: string | null;
  parent: ParentRef | null;
  completedAt: string | null;
  /** Subtasks nested under this task */
  subtasks: Task[];
  /** Task dependency refs: tasks that must complete before this can start */
  dependencies: ParentRef[];
  /** Recurrence schedule for repeating tasks */
  recurrence: TaskRecurrence;
  tags: string[];
  /** Links tasks created from the same recurring series */
  recurrenceGroupId?: string | null;
  /** Accumulated focus minutes spent on this task */
  timeSpentMinutes?: number;
}

export interface Note extends Timestamps {
  id: ID;
  title: string;
  body: string;
  pinned: boolean;
  tags: string[];
  parent: ParentRef | null;
}

export type Repeat = "none" | "daily" | "weekdays" | "weekly" | "monthly";

export interface Reminder extends Timestamps {
  id: ID;
  title: string;
  message: string;
  /** ISO timestamp of the next time this reminder should fire */
  remindAt: string;
  repeat: Repeat;
  parent: ParentRef | null;
  done: boolean;
  lastFiredAt: string | null;
  firedCount: number;
}

export type AccentTheme = "default" | "ocean" | "violet" | "forest" | "rose";

export const ACCENTS: { value: AccentTheme; label: string }[] = [
  { value: "default", label: "Ember" },
  { value: "ocean", label: "Ocean" },
  { value: "violet", label: "Violet" },
  { value: "forest", label: "Forest" },
  { value: "rose", label: "Rose" },
];

export type DocFormat = "docx" | "xlsx" | "pdf" | "txt" | "md";

export interface SheetCell {
  value: string;
  type: "text" | "number" | "date" | "boolean" | "rich_text";
}

export interface Sheet {
  id: ID;
  name: string;
  /** Rows in the sheet, each row is an array of cells */
  rows: SheetCell[][];
  /** Column headers */
  headers: string[];
  /** Current active cell (row, column) */
  activeCell: { row: number; column: number } | null;
  /** Current selection (start and end cells) */
  selection: { start: { row: number; column: number }; end: { row: number; column: number } } | null;
  /** Current cell editing state */
  editing: { row: number; column: number; value: string } | null;
}

export interface Table {
  id: ID;
  name: string;
  /** Table headers */
  headers: string[];
  /** Table rows, each row is an array of cell values */
  rows: string[][];
  /** Current active cell (row, column) */
  activeCell: { row: number; column: number } | null;
  /** Current selection (start and end cells) */
  selection: { start: { row: number; column: number }; end: { row: number; column: number } } | null;
  /** Current cell editing state */
  editing: { row: number; column: number; value: string } | null;
}

export interface Attachment {
  id: ID;
  /** Original file name at upload time */
  originalName: string;
  /** Stored file name on disk */
  storedName: string;
  /** Absolute or relative path to the file */
  path: string;
  mime: string;
  size: number;
  format: DocFormat;
  /** ISO timestamp when the attachment was added */
  createdAt: string;
}

export interface Doc extends Timestamps {
  id: ID;
  title: string;
  /** Plain-text or markdown body */
  body: string;
  tags: string[];
  parent: ParentRef | null;
  attachments: Attachment[];
  /** Last known text extracted for search/preview */
  preview: string;
  /** Support for spreadsheet-like documents with sheets */
  sheets: Sheet[];
  /** Support for structured tables */
  tables: Table[];
}

export type MergeMode = "delete" | "archive";

export type SearchScope = "all" | "links" | "tasks" | "notes" | "reminders" | "tools" | "docs";

export type SearchSort = "relevance" | "date-desc" | "date-asc" | "due-date-asc" | "favorited";

export interface SearchQuery {
  scope: SearchScope;
  q: string;
  tags: string[];
  sort: SearchSort;
  limit: number;
  offset: number;
}

export interface SearchResult {
  id: ID;
  type: ItemType;
  title: string;
  excerpt: string;
  score: number;
  matchedFields: string[];
  createdAt: string;
  updatedAt: string;
  tags: string[];
  dueDate: string | null;
  favorite: boolean;
  pinned: boolean;
}

export interface AutomationRule {
  id: string;
  name: string;
  enabled: boolean;
  condition: "stale_inbox_links" | "overdue_tasks" | "done_tasks" | "domain_tag";
  action: "archive" | "tag";
  value?: string;
  thresholdDays?: number;
}

export interface AppLockSettings {
  enabled: boolean;
  passwordHash: string | null;
  autoLockMinutes?: number;
}

export interface VersionHistoryEntry {
  id: string;
  itemType: ItemType;
  itemId: string;
  title: string;
  snapshot: string;
  createdAt: string;
}

export interface Settings {
  notifications: boolean;
  sound: boolean;
  /** 0 disables auto-archiving */
  autoArchiveDoneTasksDays: number;
  mergeMode: MergeMode;
  closeToTray: boolean;
  launchAtLogin: boolean;
  weekStartsOn: 0 | 1;
  /** Snapshot the workspace to the app data folder automatically (desktop only) */
  autoBackup: boolean;
  /** Enable the global search overlay (Ctrl+K) */
  searchEnabled: boolean;
  /** Enable quick capture hotkey overlay */
  quickCaptureEnabled: boolean;
  theme: "light" | "dark" | "system";
  /** Accent colour theme applied via the data-accent attribute */
  accent: AccentTheme;
  /** Monitor clipboard and offer Quick Capture when new URL/text is detected */
  clipboardMonitor: boolean;
  /** Show NLP parse preview in Quick Capture before saving */
  nlpQuickCapture: boolean;
    /** Multi-device sync: enable manual sync panel */
  syncEnabled: boolean;
  /** User-defined automation rules */
  automationRules?: AutomationRule[];
  /** Optional app lock */
  appLock?: AppLockSettings;
  /** Per-tag colour overrides (tag name lowercased -> hex/css colour) */
  tagColors?: Record<string, string>;
  /** Sidebar density: expanded (full labels), collapsed (icons only), hidden. */
  sidebarMode: "expanded" | "collapsed" | "hidden";
  /** Premium feature configuration */
  premium: PremiumSettings;
  /** Bring-your-own-key AI configuration (keys live in the main process). */
  ai: AISettings;
}

/**
 * AI settings persisted with the workspace. API keys are NOT stored here:
 * workspace.json is exported in backups, so keys live in an encrypted file
 * in the app data folder and only the main process can read them.
 */
export interface AISettings {
  enabled: boolean;
  /** Provider id from src/lib/ai/providers.ts */
  providerId: string;
  model: string;
  /** Empty uses the provider default endpoint. */
  baseUrl: string;
  temperature: number;
  maxTokens: number;
  /** Ask the model to keep answers short by default. */
  concise: boolean;
  /** Stream tokens as they arrive instead of waiting for the whole answer. */
  streaming: boolean;
  /** Optional per-feature model override (feature id -> model id). */
  perFeatureModel: Record<string, string>;
  /** Mask links, emails and long numbers before an editor payload is sent. */
  redact?: boolean;
  /** How the person writes, in their own words, used to steer rewrites. */
  voice?: string;
  /** Recently accepted rewrites, kept locally as short style samples. */
  voiceSamples?: string[];
}

/** One completed AI call, kept locally for the spend ledger. */
export interface AIUsageEntry {
  id: ID;
  at: string;
  /** Feature id (copilot, enrich, write…) or "test" for the connection check. */
  feature: string;
  providerId: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** Wall-clock duration in milliseconds. */
  ms: number;
  /**
   * Estimated USD cost, resolved when the call is recorded: 0 for local
   * runtimes, a number for priced providers, null when the endpoint has no
   * list price (a custom gateway). Kept on the entry so history stays
   * meaningful if the price table changes later.
   */
  costUsd?: number | null;
}

/** A saved AI result, so outputs outlive the panel that produced them. */
export interface AIOutput {
  id: ID;
  at: string;
  feature: string;
  title: string;
  body: string;
  providerId: string;
  model: string;
}

/** Surfaces whose text AI can edit, for the durable edit history. */
export type AIEditSurface = "note" | "doc" | "task" | "link" | "tool" | "reminder" | "journal";
export type AIEditField = "body" | "details" | "description" | "message" | "title";

/**
 * One accepted AI change to a saved item. `before` is the whole field as it was,
 * so the change can be undone after the toast is long gone. Records are local,
 * capped, and never leave the workspace file.
 */
export interface AIEditRecord {
  id: ID;
  at: string;
  surface: AIEditSurface;
  itemId: ID;
  field: AIEditField;
  label: string;
  before: string;
  after: string;
}

/** A persisted Copilot conversation. */
export interface AIConversation {
  id: ID;
  createdAt: string;
  updatedAt: string;
  title: string;
  messages: { role: "user" | "assistant"; content: string }[];
}

export interface WorkspaceData {
  version: number;
  /** Spend ledger (local only, never sent anywhere). */
  aiUsage: AIUsageEntry[];
  /** Saved AI results shown in the Studio history. */
  aiOutputs: AIOutput[];
  /** Persisted Copilot conversations. */
  aiConversations: AIConversation[];
  /** Accepted AI edits, newest first (durable undo). */
  aiEdits?: AIEditRecord[];
  links: LinkItem[];
  tools: Tool[];
  tasks: Task[];
  notes: Note[];
  reminders: Reminder[];
  docs: Doc[];
  focusSessions: FocusSession[];
  journalEntries: JournalEntry[];
  toolComparisons: ToolComparison[];
  settings: Settings;
  dismissedMatches: string[];
  onboarded: boolean;
  habits: Habit[];
  versionHistory?: VersionHistoryEntry[];
}

export const COLLECTION: Record<
  ItemType,
  "links" | "tools" | "tasks" | "notes" | "reminders" | "docs"
> = {
  link: "links",
  tool: "tools",
  task: "tasks",
  note: "notes",
  reminder: "reminders",
  doc: "docs",
};

export const DEFAULT_PREMIUM_SETTINGS: PremiumSettings = {
  pomodoroWorkMinutes: 25,
  pomodoroBreakMinutes: 5,
  pomodoroLongBreakMinutes: 15,
  pomodoroSessionsBeforeLongBreak: 4,
  pomodoroSound: true,
  showUpNext: true,
  defaultJournalMood: "okay",
};

export const DEFAULT_AI_SETTINGS: AISettings = {
  enabled: false,
  providerId: "openai",
  model: "gpt-4o-mini",
  baseUrl: "",
  temperature: 0.4,
  maxTokens: 1200,
  concise: true,
  streaming: true,
  perFeatureModel: {},
  redact: false,
  voice: "",
  voiceSamples: [],
};

export const DEFAULT_SETTINGS: Settings = {
  notifications: true,
  sound: true,
  autoArchiveDoneTasksDays: 14,
  mergeMode: "delete",
  closeToTray: true,
  launchAtLogin: false,
  weekStartsOn: 1,
  autoBackup: true,
  searchEnabled: true,
  quickCaptureEnabled: true,
  theme: "system",
  accent: "default",
  clipboardMonitor: false,
  nlpQuickCapture: true,
  syncEnabled: false,
  automationRules: [],
  appLock: { enabled: false, passwordHash: null },
  sidebarMode: "expanded",
  premium: DEFAULT_PREMIUM_SETTINGS,
  ai: DEFAULT_AI_SETTINGS,
  tagColors: {},
};

export const LINK_STATUSES: { value: LinkStatus; label: string; hint: string }[] = [
  { value: "inbox", label: "Inbox", hint: "Saved, not sorted yet" },
  { value: "active", label: "In use", hint: "Working with it now" },
  { value: "reference", label: "Reference", hint: "Keep for later lookups" },
  { value: "done", label: "Done", hint: "Read, watched or finished" },
];

export const TOOL_STATUSES: { value: ToolStatus; label: string; hint: string }[] = [
  { value: "idea", label: "Idea", hint: "Worth a look someday" },
  { value: "evaluating", label: "Evaluating", hint: "Trying it out" },
  { value: "adopting", label: "Adopting", hint: "Setting it up" },
  { value: "active", label: "Active", hint: "Part of the toolkit" },
  { value: "paused", label: "Paused", hint: "On hold for now" },
  { value: "retired", label: "Retired", hint: "No longer used" },
];

export const PRIORITIES: { value: Priority; label: string; rank: number }[] = [
  { value: "urgent", label: "Urgent", rank: 4 },
  { value: "high", label: "High", rank: 3 },
  { value: "medium", label: "Medium", rank: 2 },
  { value: "low", label: "Low", rank: 1 },
];

export const REPEATS: { value: Repeat; label: string }[] = [
  { value: "none", label: "Does not repeat" },
  { value: "daily", label: "Every day" },
  { value: "weekdays", label: "Every weekday" },
  { value: "weekly", label: "Every week" },
  { value: "monthly", label: "Every month" },
];

export const TASK_STATUSES: { value: TaskStatus; label: string }[] = [
  { value: "todo", label: "To do" },
  { value: "doing", label: "In progress" },
  { value: "done", label: "Done" },
];

export const TASK_RECURRENCES: { value: TaskRecurrence; label: string }[] = [
  { value: "none", label: "Does not repeat" },
  { value: "daily", label: "Every day" },
  { value: "weekdays", label: "Every weekday" },
  { value: "weekly", label: "Every week" },
  { value: "monthly", label: "Every month" },
];

export const ITEM_LABEL: Record<ItemType, { one: string; many: string }> = {
  link: { one: "link", many: "links" },
  tool: { one: "tool", many: "tools" },
  task: { one: "task", many: "tasks" },
  note: { one: "note", many: "notes" },
  reminder: { one: "reminder", many: "reminders" },
  doc: { one: "document", many: "documents" },
};

const PRIORITY_RANK_MAP: Record<Priority, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export function priorityRank(p: Priority): number {
  return PRIORITY_RANK_MAP[p] ?? 0;
}

/* ---------- Premium feature types ---------- */

export type FocusSessionStatus = "idle" | "running" | "paused" | "complete";

export interface FocusSession {
  id: ID;
  taskId: ID | null;
  title: string;
  plannedMinutes: number;
  elapsedSeconds: number;
  status: FocusSessionStatus;
  breaks: number;
  startedAt: string | null;
  completedAt: string | null;
}

export type JournalMood = "great" | "good" | "okay" | "rough" | "bad";

export interface JournalEntry {
  id: ID;
  /** Local calendar date, yyyy-MM-dd — one entry per day */
  date: string;
  title: string;
  body: string;
  mood: JournalMood;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface HabitCheck {
  date: string; // yyyy-MM-dd
  done: boolean;
}

export interface Habit {
  id: ID;
  name: string;
  description: string;
  color: string;
  targetPerWeek: number;
  checks: HabitCheck[];
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface ToolComparison {
  id: ID;
  name: string;
  /** The two tool ids being compared */
  toolA: ID;
  toolB: ID;
  criteria: string[];
  scores: Record<string, { a: number; b: number }>;
  notes: string;
  winner: "a" | "b" | "tie" | null;
  createdAt: string;
  updatedAt: string;
}

/* ---------- Premium feature settings ---------- */

export interface PremiumSettings {
  /** Pomodoro work interval in minutes */
  pomodoroWorkMinutes: number;
  /** Pomodoro break interval in minutes */
  pomodoroBreakMinutes: number;
  /** Pomodoro long break interval in minutes */
  pomodoroLongBreakMinutes: number;
  /** Pomodoro sessions before long break */
  pomodoroSessionsBeforeLongBreak: number;
  /** Play a sound when a focus session ends */
  pomodoroSound: boolean;
  /** Show the up-next task suggestion on the dashboard */
  showUpNext: boolean;
  /** Default journal mood when opening today's entry */
  defaultJournalMood: JournalMood;
}


