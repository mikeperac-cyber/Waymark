import { create } from "zustand";
import { toast } from "sonner";
import { bridge, normalizeReadResult, normalizeWriteResult } from "./platform";
import type {
  WorkspaceData,
  LinkItem,
  Tool,
  Task,
  Note,
  Reminder,
  Doc,
  Settings,
  ItemType,
  Step,
  ParentRef,
  TaskStatus,
  SearchQuery,
  SearchResult,
  FocusSession,
  JournalEntry,
  ToolComparison,
  Habit,
  ID,
  AIOutput,
  AIUsageEntry,
  AIConversation,
  AIEditRecord,
} from "./types";
import { COLLECTION, DEFAULT_AI_SETTINGS, DEFAULT_SETTINGS, DEFAULT_PREMIUM_SETTINGS } from "./types";
import { uid, nowIso } from "./id";
import { addDays, today, compareDates, localDate } from "./dates";
import { emptySearchQuery, runUnifiedSearch } from "./search";
import { downloadTextFile, parseBackup, serializeWorkspace } from "./backup";
import { tableToCsv } from "./tables";
import { WORKSPACE_VERSION } from "./migrations";
import { mergeWorkspaces, describeMerge } from "./merge";
import { recordVersion } from "./version-history";

const STORAGE_KEY = "waymark-data-v1";
const UNDO_LIMIT = 40;
const DEBOUNCE_WRITE_MS = 80;

let pendingFlushData: WorkspaceData | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let persistenceBlocked = false;
let saveFailureShown = false;
let saveRetryTimer: ReturnType<typeof setTimeout> | null = null;

export function emptyWorkspace(): WorkspaceData {
  return {
    version: WORKSPACE_VERSION,
    links: [],
    tools: [],
    tasks: [],
    notes: [],
    reminders: [],
    docs: [],
    focusSessions: [],
    journalEntries: [],
    toolComparisons: [],
    habits: [],
    aiUsage: [],
    aiOutputs: [],
    aiConversations: [],
    aiEdits: [],
    settings: { ...DEFAULT_SETTINGS },
    dismissedMatches: [],
        onboarded: false,
    versionHistory: [],
  };
}

/** Fill fields added after a task was first persisted (tags/subtasks/deps/recurrence). */
export function normalizeTask(t: Task): Task {
  return {
    ...t,
    tags: t.tags ?? [],
    subtasks: (t.subtasks ?? []).map(normalizeTask),
    dependencies: t.dependencies ?? [],
    recurrence: t.recurrence ?? "none",
    recurrenceGroupId: t.recurrenceGroupId ?? null,
    timeSpentMinutes: Number.isFinite(t.timeSpentMinutes) ? t.timeSpentMinutes! : 0,
  };
}

/** Fill fields added after a doc was first persisted (attachments/preview). */
export function normalizeDoc(d: Doc): Doc {
  return {
    ...d,
    tags: d.tags ?? [],
    attachments: d.attachments ?? [],
    preview: d.preview ?? "",
    sheets: d.sheets ?? [],
    tables: d.tables ?? [],
  };
}

const PARENT_TYPES = ["tool", "link", "task", "doc"] as const;

function normalizeParent(p: ParentRef | null | undefined): ParentRef | null {
  return p && typeof p === "object" && PARENT_TYPES.includes(p.type as (typeof PARENT_TYPES)[number]) && typeof p.id === "string"
    ? { type: p.type, id: p.id }
    : null;
}

const LINK_STATUSES = ["inbox", "active", "reference", "done"];
const TOOL_STATUSES = ["idea", "evaluating", "adopting", "active", "paused", "retired"];
const TASK_STATUSES = ["todo", "doing", "done"];
const PRIORITIES = ["low", "medium", "high", "urgent"];
const REPEATS = ["none", "daily", "weekdays", "weekly", "monthly"];

export function normalizeLink(l: LinkItem): LinkItem {
  return {
    ...l,
    tags: l.tags ?? [],
    toolIds: l.toolIds ?? [],
    visits: Number.isFinite(l.visits) && l.visits >= 0 ? l.visits : 0,
    lastVisitedAt: l.lastVisitedAt ?? null,
    status: LINK_STATUSES.includes(l.status) ? l.status : "inbox",
    favorite: Boolean(l.favorite),
  };
}

export function normalizeTool(t: Tool): Tool {
  return {
    ...t,
    tags: t.tags ?? [],
    steps: (t.steps ?? []).filter((s) => s && typeof s === "object"),
    status: TOOL_STATUSES.includes(t.status) ? t.status : "idea",
    rating: Number.isFinite(t.rating) ? Math.max(0, Math.min(5, t.rating)) : 0,
  };
}

export function normalizeNote(n: Note): Note {
  return { ...n, tags: n.tags ?? [], parent: normalizeParent(n.parent), pinned: Boolean(n.pinned) };
}

export function normalizeReminder(r: Reminder): Reminder {
  return {
    ...r,
    parent: normalizeParent(r.parent),
    repeat: REPEATS.includes(r.repeat) ? r.repeat : "none",
    done: Boolean(r.done),
    lastFiredAt: r.lastFiredAt ?? null,
    firedCount: Number.isFinite(r.firedCount) && r.firedCount >= 0 ? r.firedCount : 0,
  };
}

function normalizeTaskDeep(t: Task): Task {
  return {
    ...normalizeTask(t),
    parent: normalizeParent(t.parent),
    dependencies: (t.dependencies ?? []).filter(
      (p) => p && typeof p === "object" && typeof p.id === "string" && PARENT_TYPES.includes(p.type as (typeof PARENT_TYPES)[number]),
    ),
    subtasks: (t.subtasks ?? []).filter((s) => s && typeof s === "object").map(normalizeTaskDeep),
        priority: PRIORITIES.includes(t.priority) ? t.priority : "medium",
    status: TASK_STATUSES.includes(t.status) ? t.status : "todo",
    dueDate: typeof t.dueDate === "string" ? t.dueDate : null,
    recurrenceGroupId: typeof t.recurrenceGroupId === "string" ? t.recurrenceGroupId : null,
    timeSpentMinutes: typeof t.timeSpentMinutes === "number" && Number.isFinite(t.timeSpentMinutes) && t.timeSpentMinutes >= 0 ? t.timeSpentMinutes : 0,
  };
}

export function normalizeWorkspace(data: WorkspaceData): WorkspaceData {
  return {
    ...data,
    links: (data.links ?? []).map(normalizeLink),
    tools: (data.tools ?? []).map(normalizeTool),
    notes: (data.notes ?? []).map(normalizeNote),
    reminders: (data.reminders ?? []).map(normalizeReminder),
    tasks: (data.tasks ?? []).map(normalizeTaskDeep),
    docs: (data.docs ?? []).map(normalizeDoc),
    focusSessions: data.focusSessions ?? [],
    journalEntries: data.journalEntries ?? [],
    toolComparisons: data.toolComparisons ?? [],
    habits: data.habits ?? [],
    versionHistory: Array.isArray(data.versionHistory) ? data.versionHistory : [],
    aiUsage: Array.isArray(data.aiUsage) ? data.aiUsage.slice(-500) : [],
    aiOutputs: Array.isArray(data.aiOutputs) ? data.aiOutputs.slice(0, 100) : [],
    aiConversations: Array.isArray(data.aiConversations) ? data.aiConversations.slice(-50) : [],
    aiEdits: Array.isArray(data.aiEdits) ? data.aiEdits.slice(0, 60) : [],
    settings: {
      ...DEFAULT_SETTINGS,
      ...data.settings,
      premium: { ...DEFAULT_PREMIUM_SETTINGS, ...data.settings?.premium },
      ai: {
        ...DEFAULT_AI_SETTINGS,
        ...data.settings?.ai,
        perFeatureModel:
          data.settings?.ai?.perFeatureModel && typeof data.settings.ai.perFeatureModel === "object"
            ? { ...data.settings.ai.perFeatureModel }
            : {},
        voiceSamples: Array.isArray(data.settings?.ai?.voiceSamples)
          ? data.settings.ai.voiceSamples.filter((s): s is string => typeof s === "string").slice(-3)
          : [],
      },
          tagColors: { ...DEFAULT_SETTINGS.tagColors, ...(data.settings?.tagColors ?? {}) },
      automationRules: Array.isArray(data.settings?.automationRules) ? data.settings.automationRules : [],
      appLock: {
        enabled: Boolean(data.settings?.appLock?.enabled),
        passwordHash: typeof data.settings?.appLock?.passwordHash === "string" ? data.settings.appLock.passwordHash : null,
        autoLockMinutes: typeof data.settings?.appLock?.autoLockMinutes === "number" ? data.settings.appLock.autoLockMinutes : 0,
      },
    },
  };
}

function loadWorkspace(): { data: WorkspaceData; error: string | null } {
  try {
    const desktop = bridge();
    if (desktop) {
      const res = normalizeReadResult(desktop.readWorkspace());
      if (!res.ok) {
        // The file may exist and hold real data but could not be read
        // (locked, permissions, disk glitch). Treat it like a corrupt save:
        // block persistence so the next mutation cannot overwrite it.
        persistenceBlocked = true;
        return {
          data: emptyWorkspace(),
          error:
            "Waymark could not read your saved workspace (the file may be locked or unreadable). Nothing has been written to it. Close other programs using the file and restart Waymark, or restore from a snapshot.",
        };
      }
      if (!res.value) return { data: emptyWorkspace(), error: null };
      return { data: normalizeWorkspace(parseBackup(res.value)), error: null };
    }
    const raw = (globalThis as any).localStorage.getItem(STORAGE_KEY);
    if (!raw) return { data: emptyWorkspace(), error: null };
    return { data: normalizeWorkspace(parseBackup(raw)), error: null };
  } catch (e) {
    // Corrupt or unreadable save: never overwrite it silently — block writes
    // until the user chooses to restore a snapshot or start fresh.
    persistenceBlocked = true;
    const message = e instanceof Error ? e.message : "The saved workspace could not be read.";
    return { data: emptyWorkspace(), error: message };
  }
}

function handleWriteResult(res: unknown): void {
  const r = normalizeWriteResult(res);
  if (r.ok) {
    saveFailureShown = false;
    return;
  }
  if (r.reason === "invalid-payload") {
    // The app itself built a payload the store layer refuses to write —
    // retrying the same data every 5 s can never succeed, so stop the loop
    // and say something true instead of "check disk space".
    if (!saveFailureShown) {
      saveFailureShown = true;
      toast.error("Waymark rejected a workspace save as invalid.", {
        description:
          "Your data stays in memory. Export a JSON backup from Settings now, then restart Waymark.",
      });
    }
    return;
  }
  reportSaveFailure();
}

function reportSaveFailure(): void {
  if (!saveFailureShown) {
    saveFailureShown = true;
    toast.error("Waymark could not save your workspace.", {
      description: "Check disk space and permissions. Changes stay in memory and saving will be retried.",
    });
  }
  if (!saveRetryTimer) {
    saveRetryTimer = setTimeout(() => {
      saveRetryTimer = null;
      if (saveFailureShown && !persistenceBlocked) persist(useStore.getState().data);
    }, 5000);
  }
}

export function flushPendingPersistence(): void {
  if (persistenceBlocked || !pendingFlushData) return;
  const data = pendingFlushData;
  pendingFlushData = null;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  try {
    const desktop = bridge();
    const json = JSON.stringify(data);
    if (desktop) {
      handleWriteResult(desktop.writeWorkspace(json));
    } else {
      (globalThis as any).localStorage.setItem(STORAGE_KEY, json);
      saveFailureShown = false;
    }
  } catch {
    reportSaveFailure();
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", flushPendingPersistence);
  window.addEventListener("pagehide", flushPendingPersistence);
}

function persist(data: WorkspaceData): void {
  if (persistenceBlocked) return;
  try {
    const desktop = bridge();
    if (desktop) {
      if (typeof desktop.writeWorkspaceAsync === "function") {
        pendingFlushData = data;
        if (flushTimer) clearTimeout(flushTimer);
        flushTimer = setTimeout(() => {
          const snapshot = pendingFlushData;
          pendingFlushData = null;
          flushTimer = null;
          if (snapshot && desktop.writeWorkspaceAsync) {
            desktop
              .writeWorkspaceAsync(JSON.stringify(snapshot))
              .then(handleWriteResult)
              .catch(() => reportSaveFailure());
          }
        }, DEBOUNCE_WRITE_MS);
      } else {
        handleWriteResult(desktop.writeWorkspace(JSON.stringify(data)));
      }
    } else {
      (globalThis as any).localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      saveFailureShown = false;
    }
  } catch {
    reportSaveFailure();
  }
}

interface StoreState {
  data: WorkspaceData;
  undoStack: WorkspaceData[];
  hydrated: boolean;
  loadError: string | null;
  restoreFromBackup: () => Promise<boolean>;
  dismissLoadError: () => void;

  // Search state
  searchQuery: SearchQuery;
  searchResults: SearchResult[];
  searchActive: boolean;

  // Quick capture overlay
  captureOpen: boolean;
  setCaptureOpen: (open: boolean) => void;

  hydrate: () => void;
  replaceAll: (data: WorkspaceData) => void;
  undo: () => void;
  canUndo: () => boolean;
  updateSettings: (patch: Partial<Settings>) => void;
  setOnboarded: () => void;
  dismissMatch: (key: string) => void;

  // ---------- AI ledger, history ----------
  /** Append a completed call to the local spend ledger (capped, non-undoable). */
  logAIUsage: (entry: Omit<AIUsageEntry, "id" | "at">) => void;
  clearAIUsage: () => void;
  addAIOutput: (entry: Omit<AIOutput, "id" | "at">) => AIOutput;
  removeAIOutput: (id: string) => void;
  saveAIConversation: (conversation: { id?: string; title: string; messages: AIConversation["messages"] }) => string;
  deleteAIConversation: (id: string) => void;

  /** Remember an accepted AI change to a saved item (durable undo). */
  logAIEdit: (entry: Omit<AIEditRecord, "id" | "at">) => AIEditRecord;
  /** Put the field back to what it was before the AI change, if untouched since. */
  revertAIEdit: (id: string) => boolean;

  addLink: (input: Partial<LinkItem> & { url: string }) => LinkItem;
  updateLink: (id: string, patch: Partial<LinkItem>) => void;
  updateLinks: (ids: string[], patch: Partial<LinkItem>) => void;
  bulkTagLinks: (ids: string[], addTag?: string, removeTag?: string) => void;
  bulkTagItems: (type: ItemType, ids: string[], addTag?: string, removeTag?: string) => void;
  addLinks: (inputs: (Partial<LinkItem> & { url: string })[]) => number;

  addTool: (input: Partial<Tool> & { name: string }) => Tool;
  updateTool: (id: string, patch: Partial<Tool>) => void;
  addStep: (toolId: string, text: string) => void;
  toggleStep: (toolId: string, stepId: string) => void;
  removeStep: (toolId: string, stepId: string) => void;
  reorderSteps: (toolId: string, steps: Step[]) => void;

  addTask: (input: Partial<Task> & { title: string }) => Task;
  updateTask: (id: string, patch: Partial<Task>) => void;
  addSubtask: (taskId: string, input: Partial<Task> & { title: string }) => Task;
  removeSubtask: (taskId: string, subtaskId: string) => void;
  reorderSubtasks: (taskId: string, subtasks: Task[]) => void;
  toggleTaskDependency: (taskId: string, depId: string, enabled: boolean) => void;
  clearTaskDependencies: (taskId: string) => void;

  addNote: (input: Partial<Note> & { title: string }) => Note;
  updateNote: (id: string, patch: Partial<Note>) => void;

  addReminder: (input: Partial<Reminder> & { title: string; remindAt: string }) => Reminder;
  updateReminder: (id: string, patch: Partial<Reminder>) => void;
  updateReminders: (ids: string[], patch: Partial<Reminder>) => void;

  addDoc: (input: Partial<Doc> & { title: string }) => Doc;
  updateDoc: (id: string, patch: Partial<Doc>) => void;
  restoreVersionEntry: (entryId: string) => boolean;

  archiveItem: (type: ItemType, id: string) => void;
  archiveItems: (type: ItemType, ids: string[]) => void;
  restoreItem: (type: ItemType, id: string) => void;
  deleteItem: (type: ItemType, id: string) => void;
  removeItems: (type: ItemType, ids: string[]) => void;

  renameTag: (from: string, to: string) => boolean;
  removeTag: (tag: string) => boolean;

  autoArchiveDoneTasks: () => number;

  // New: export and import
  exportWorkspace: (format: "json" | "csv" | "md", scope?: ItemType[]) => void;
  importWorkspace: (file: File) => Promise<boolean>;

  // New: search
  setSearchQuery: (query: Partial<SearchQuery>) => void;
  runSearch: () => SearchResult[];
  clearSearch: () => void;

  // Sidebar density
  toggleSidebarMode: () => void;

  // ---------- Premium: Focus / Pomodoro ----------
  focusSession: FocusSession | null;
  startFocusSession: (taskId: ID | null, title: string, plannedMinutes?: number) => void;
  pauseFocusSession: () => void;
  resumeFocusSession: () => void;
  tickFocusSession: (seconds: number) => void;
  completeFocusSession: () => void;
  discardFocusSession: () => void;

  // ---------- Premium: Journal ----------
  journalEntryForDate: (date: string) => JournalEntry | undefined;
  saveJournalEntry: (entry: Partial<JournalEntry> & { date: string }) => void;

  // ---------- Premium: Tool Comparison ----------
  addToolComparison: (input: Partial<ToolComparison> & { toolA: ID; toolB: ID }) => void;
  updateToolComparison: (id: string, patch: Partial<ToolComparison>) => void;
  deleteToolComparison: (id: string) => void;

  addHabit: (input: Partial<Habit> & { name: string }) => Habit;
  updateHabit: (id: string, patch: Partial<Habit>) => void;
  toggleHabitCheck: (habitId: string, date: string) => void;
  deleteHabit: (id: string) => void;
}

function stamp<T extends object>(
  item: T & { createdAt?: string | undefined; archivedAt?: string | null | undefined },
): T & { createdAt: string; updatedAt: string; archivedAt: string | null } {
  const now = nowIso();
  return {
    ...item,
    createdAt: item.createdAt ?? now,
    updatedAt: now,
    archivedAt: item.archivedAt ?? null,
  };
}

export const useStore = create<StoreState>((set, get) => {
  /** Apply a mutation, pushing the previous state onto the undo stack. */
  function commit(mutate: (data: WorkspaceData) => WorkspaceData, undoable = true): void {
    const { data, undoStack } = get();
    const next = mutate(data);
    persist(next);
    set({
      data: next,
      undoStack: undoable ? [...undoStack.slice(-UNDO_LIMIT + 1), data] : undoStack,
    });
  }

  return {
    data: emptyWorkspace(),
    undoStack: [],
    hydrated: false,
    loadError: null,
    searchQuery: emptySearchQuery(),
    searchResults: [],
    searchActive: false,
    captureOpen: false,

    // Premium: Focus (history lives in data.focusSessions)
    focusSession: null,

    setCaptureOpen: (open) => set({ captureOpen: open }),

    hydrate: () => {
      if (get().hydrated) return;
      const { data, error } = loadWorkspace();
      set({ data, hydrated: true, loadError: error });
    },

    restoreFromBackup: async () => {
      const desktop = bridge();
      if (!desktop?.listBackups || !desktop.readBackup) return false;
      try {
        const entries = await desktop.listBackups();
        for (const entry of entries) {
          const raw = await desktop.readBackup(entry.name);
          if (!raw) continue;
          try {
            const data = normalizeWorkspace(parseBackup(raw));
            persistenceBlocked = false;
            saveFailureShown = false;
            set({ data, loadError: null, undoStack: [] });
            persist(data);
            return true;
          } catch {
            // This snapshot is also damaged — try the next one.
          }
        }
      } catch {}
      return false;
    },

    dismissLoadError: () => {
      persistenceBlocked = false;
      saveFailureShown = false;
      // Choosing to start fresh discards the in-memory session built while
      // persistence was blocked, so edits made during the block cannot leak
      // to disk once writes are unblocked (undo still keeps them).
      const blockedData = get().data;
      set({ loadError: null, data: emptyWorkspace(), undoStack: [...get().undoStack.slice(-UNDO_LIMIT + 1), blockedData] });
      persist(emptyWorkspace());
    },

    replaceAll: (data) => commit(() => normalizeWorkspace(data)),

    undo: () => {
      const { undoStack } = get();
      const prev = undoStack[undoStack.length - 1];
      if (!prev) return;
      persist(prev);
      set({ data: prev, undoStack: undoStack.slice(0, -1) });
    },
    canUndo: () => get().undoStack.length > 0,

    updateSettings: (patch) =>
      commit((d) => ({ ...d, settings: { ...d.settings, ...patch } }), false),

    setOnboarded: () => commit((d) => ({ ...d, onboarded: true }), false),

    logAIUsage: (entry) =>
      commit(
        (d) => ({
          ...d,
          aiUsage: [...(d.aiUsage ?? []), { ...entry, id: uid(), at: nowIso() }].slice(-500),
        }),
        false,
      ),

    clearAIUsage: () => commit((d) => ({ ...d, aiUsage: [] }), false),

    addAIOutput: (entry) => {
      const output: AIOutput = { ...entry, id: uid(), at: nowIso() };
      commit((d) => ({ ...d, aiOutputs: [output, ...(d.aiOutputs ?? [])].slice(0, 100) }), false);
      return output;
    },

    removeAIOutput: (id) =>
      commit((d) => ({ ...d, aiOutputs: (d.aiOutputs ?? []).filter((o) => o.id !== id) }), false),

    logAIEdit: (entry) => {
      const record: AIEditRecord = { ...entry, id: uid(), at: nowIso() };
      commit((d) => {
        // One record per field is enough: `before` is the whole field, so it
        // already describes the state before any AI touched it. Keeping only
        // the latest stops the history growing with every small rewrite.
        const rest = (d.aiEdits ?? []).filter(
          (e) => !(e.surface === record.surface && e.itemId === record.itemId && e.field === record.field),
        );
        return { ...d, aiEdits: [record, ...rest].slice(0, 60) };
      }, false);
      return record;
    },

    revertAIEdit: (id) => {
      const { data } = get();
      const edit = (data.aiEdits ?? []).find((e) => e.id === id);
      if (!edit) return false;
      const current = (() => {
        switch (edit.surface) {
          case "note": {
            const item = data.notes.find((n) => n.id === edit.itemId);
            return item ? (edit.field === "title" ? item.title : item.body) : null;
          }
          case "doc": {
            const item = data.docs.find((d) => d.id === edit.itemId);
            return item ? (edit.field === "title" ? item.title : item.body) : null;
          }
          case "task": {
            const item = data.tasks.find((t) => t.id === edit.itemId);
            return item ? (edit.field === "title" ? item.title : item.details) : null;
          }
          case "link": {
            const item = data.links.find((l) => l.id === edit.itemId);
            return item ? (edit.field === "title" ? item.title : item.description) : null;
          }
          case "tool": {
            const item = data.tools.find((t) => t.id === edit.itemId);
            return item ? (edit.field === "title" ? item.name : item.description) : null;
          }
          case "reminder": {
            const item = data.reminders.find((r) => r.id === edit.itemId);
            return item ? (edit.field === "title" ? item.title : item.message) : null;
          }
          case "journal": {
            const item = data.journalEntries.find((e) => e.id === edit.itemId);
            return item ? (edit.field === "title" ? item.title : item.body) : null;
          }
        }
      })();
      // A manual edit after the AI change means the stored `before` would throw
      // that work away. Refuse instead of silently overwriting it.
      if (current === null || current !== edit.after) return false;

      switch (edit.surface) {
        case "note":
          get().updateNote(edit.itemId, edit.field === "title" ? { title: edit.before } : { body: edit.before });
          break;
        case "doc":
          get().updateDoc(edit.itemId, edit.field === "title" ? { title: edit.before } : { body: edit.before });
          break;
        case "task":
          get().updateTask(edit.itemId, edit.field === "title" ? { title: edit.before } : { details: edit.before });
          break;
        case "link":
          get().updateLink(edit.itemId, edit.field === "title" ? { title: edit.before } : { description: edit.before });
          break;
        case "tool":
          get().updateTool(edit.itemId, edit.field === "title" ? { name: edit.before } : { description: edit.before });
          break;
        case "reminder":
          get().updateReminder(edit.itemId, edit.field === "title" ? { title: edit.before } : { message: edit.before });
          break;
        case "journal": {
          const entry = data.journalEntries.find((e) => e.id === edit.itemId);
          if (!entry) return false;
          get().saveJournalEntry(
            edit.field === "title"
              ? { date: entry.date, title: edit.before }
              : { date: entry.date, body: edit.before },
          );
          break;
        }
      }
      commit((d) => ({ ...d, aiEdits: (d.aiEdits ?? []).filter((e) => e.id !== id) }), false);
      return true;
    },

    saveAIConversation: (conversation) => {
      const id = conversation.id ?? uid();
      const now = nowIso();
      commit((d) => {
        const existing = (d.aiConversations ?? []).find((c) => c.id === id);
        const saved: AIConversation = {
          id,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
          title: conversation.title.slice(0, 120),
          messages: conversation.messages.slice(-40),
        };
        const rest = (d.aiConversations ?? []).filter((c) => c.id !== id);
        return { ...d, aiConversations: [...rest, saved].slice(-50) };
      },
      false,
      );
      return id;
    },

    deleteAIConversation: (id) =>
      commit((d) => ({ ...d, aiConversations: (d.aiConversations ?? []).filter((c) => c.id !== id) }), false),

    dismissMatch: (key) =>
      commit(
        (d) => ({
          ...d,
          dismissedMatches: [...d.dismissedMatches.filter((k) => k !== key), key].slice(-500),
        }),
        false,
      ),

    addLink: (input) => {
      const link: LinkItem = stamp({
        id: uid(),
        url: input.url,
        title: input.title ?? input.url,
        description: input.description ?? "",
        tags: input.tags ?? [],
        status: input.status ?? "inbox",
        favorite: input.favorite ?? false,
        toolIds: input.toolIds ?? [],
        visits: input.visits ?? 0,
        lastVisitedAt: input.lastVisitedAt ?? null,
        createdAt: input.createdAt,
      });
      commit((d) => ({ ...d, links: [link, ...d.links] }));
      return link;
    },

        updateLink: (id, patch) => {
      const current = get().data.links.find((l) => l.id === id);
      commit((d) => {
        const next = { ...d, links: d.links.map((l) => (l.id === id ? { ...l, ...patch, updatedAt: nowIso() } : l)) };
        return current ? recordVersion(next, "link", id, current.title, current) : next;
      });
    },

    updateLinks: (ids, patch) => {
      if (!ids.length) return;
      const idSet = new Set(ids);
      const now = nowIso();
      commit((d) => ({
        ...d,
        links: d.links.map((l) => (idSet.has(l.id) ? { ...l, ...patch, updatedAt: now } : l)),
      }));
    },

    bulkTagLinks: (ids, addTag, removeTag) => {
      if (!ids.length) return;
      const idSet = new Set(ids);
      const add = addTag?.trim().toLowerCase();
      const remove = removeTag?.trim().toLowerCase();
      const now = nowIso();
      commit((d) => ({
        ...d,
        links: d.links.map((l) => {
          if (!idSet.has(l.id)) return l;
          let tags = l.tags;
          if (remove) tags = tags.filter((t) => t.toLowerCase() !== remove);
          if (add && !tags.some((t) => t.toLowerCase() === add)) tags = [...tags, add];
          return { ...l, tags, updatedAt: now };
        }),
      }));
    },

    bulkTagItems: (type, ids, addTag, removeTag) => {
      if (!ids.length) return;
      const idSet = new Set(ids);
      const add = addTag?.trim().toLowerCase();
      const remove = removeTag?.trim().toLowerCase();
      if (!add && !remove) return;
      const key = COLLECTION[type];
      const now = nowIso();
      commit((d) => {
        const items = d[key] as unknown as { id: string; tags: string[]; updatedAt: string }[];
        return {
          ...d,
          [key]: items.map((item) => {
            if (!idSet.has(item.id)) return item;
            let tags = item.tags;
            if (remove) tags = tags.filter((tag) => tag.toLowerCase() !== remove);
            if (add && !tags.some((tag) => tag.toLowerCase() === add)) tags = [...tags, add];
            return { ...item, tags, updatedAt: now };
          }),
        };
      });
    },

    addLinks: (inputs) => {
      const existing = new Set(get().data.links.map((l) => l.url));
      const seen = new Set<string>();
      const fresh = inputs.filter((i) => {
        if (existing.has(i.url) || seen.has(i.url)) return false;
        seen.add(i.url);
        return true;
      });
      if (!fresh.length) return 0;
      const links: LinkItem[] = fresh.map((input) =>
        stamp({
          id: uid(),
          url: input.url,
          title: input.title ?? input.url,
          description: input.description ?? "",
          tags: input.tags ?? [],
          status: input.status ?? "inbox",
          favorite: input.favorite ?? false,
          toolIds: input.toolIds ?? [],
          visits: input.visits ?? 0,
          lastVisitedAt: input.lastVisitedAt ?? null,
          createdAt: input.createdAt,
        }),
      );
      commit((d) => ({ ...d, links: [...links, ...d.links] }));
      return links.length;
    },

    addTool: (input) => {
      const tool: Tool = stamp({
        id: uid(),
        name: input.name,
        url: input.url ?? "",
        description: input.description ?? "",
        category: input.category ?? "",
        tags: input.tags ?? [],
        status: input.status ?? "idea",
        steps: input.steps ?? [],
        rating: input.rating ?? 0,
        cost: input.cost ?? "",
      });
      commit((d) => ({ ...d, tools: [tool, ...d.tools] }));
      return tool;
    },

    updateTool: (id, patch) => {
      const current = get().data.tools.find((t) => t.id === id);
      commit((d) => {
        const next = { ...d, tools: d.tools.map((t) => (t.id === id ? { ...t, ...patch, updatedAt: nowIso() } : t)) };
        return current ? recordVersion(next, "tool", id, current.name, current) : next;
      });
    },

    addStep: (toolId, text) =>
      commit((d) => ({
        ...d,
        tools: d.tools.map((t) =>
          t.id === toolId
            ? {
                ...t,
                steps: [...t.steps, { id: uid(), text, done: false, doneAt: null }],
                updatedAt: nowIso(),
              }
            : t,
        ),
      })),

    toggleStep: (toolId, stepId) =>
      commit((d) => ({
        ...d,
        tools: d.tools.map((t) =>
          t.id === toolId
            ? {
                ...t,
                steps: t.steps.map((s) =>
                  s.id === stepId
                    ? { ...s, done: !s.done, doneAt: !s.done ? nowIso() : null }
                    : s,
                ),
                updatedAt: nowIso(),
              }
            : t,
        ),
      })),

    removeStep: (toolId, stepId) =>
      commit((d) => ({
        ...d,
        tools: d.tools.map((t) =>
          t.id === toolId
            ? { ...t, steps: t.steps.filter((s) => s.id !== stepId), updatedAt: nowIso() }
            : t,
        ),
      })),

    reorderSteps: (toolId, steps) =>
      commit((d) => ({
        ...d,
        tools: d.tools.map((t) => (t.id === toolId ? { ...t, steps, updatedAt: nowIso() } : t)),
      })),

    addTask: (input) => {
      const id = uid();
      const task: Task = stamp({
        id,
        title: input.title,
        details: input.details ?? "",
        status: input.status ?? "todo",
        priority: input.priority ?? "medium",
        dueDate: input.dueDate ?? null,
        parent: input.parent ?? null,
        completedAt: input.completedAt ?? null,
        tags: input.tags ?? [],
        subtasks: (input.subtasks ?? []).map((s) => ({
          ...normalizeTask(s),
          parent: { type: "task", id },
        })),
                dependencies: input.dependencies ?? [],
        recurrence: input.recurrence ?? "none",
        recurrenceGroupId: input.recurrenceGroupId ?? null,
        timeSpentMinutes: input.timeSpentMinutes ?? 0,
      });
      commit((d) => ({ ...d, tasks: [task, ...d.tasks] }));
      return task;
    },

        updateTask: (id, patch) => {
      const current = get().data.tasks.find((t) => t.id === id);
      const willComplete = patch.status === "done" && current && current.status !== "done";
      commit((d) => {
        let tasks = d.tasks.map((t) => {
          if (t.id !== id) return t;
          const next = { ...t, ...patch, updatedAt: nowIso() };
          if (patch.status === "done" && t.status !== "done") next.completedAt = nowIso();
          if (patch.status && patch.status !== "done") next.completedAt = null;
          return next;
        });

        // Recurring task regeneration
        if (willComplete && current && current.recurrence && current.recurrence !== "none") {
          const groupId = current.recurrenceGroupId ?? current.id;
          const baseDate = current.dueDate ?? today();
          let nextDate = baseDate;
          const d0 = new Date(`${baseDate}T12:00:00`);
          if (current.recurrence === "daily") {
            d0.setDate(d0.getDate() + 1);
            nextDate = localDate(d0);
          } else if (current.recurrence === "weekdays") {
            do { d0.setDate(d0.getDate() + 1); } while (d0.getDay() === 0 || d0.getDay() === 6);
            nextDate = localDate(d0);
          } else if (current.recurrence === "weekly") {
            d0.setDate(d0.getDate() + 7);
            nextDate = localDate(d0);
          } else if (current.recurrence === "monthly") {
            d0.setMonth(d0.getMonth() + 1);
            nextDate = localDate(d0);
          }
          const newTask: Task = {
            ...current,
            id: uid(),
            status: "todo",
            completedAt: null,
            dueDate: nextDate,
            createdAt: nowIso(),
            updatedAt: nowIso(),
            archivedAt: null,
            recurrenceGroupId: groupId,
            timeSpentMinutes: 0,
            subtasks: [],
          };
          tasks = [newTask, ...tasks];
        }
        const next = { ...d, tasks };
        return current ? recordVersion(next, "task", id, current.title, current) : next;
      });
    },

    addNote: (input) => {
      const note: Note = stamp({
        id: uid(),
        title: input.title,
        body: input.body ?? "",
        pinned: input.pinned ?? false,
        tags: input.tags ?? [],
        parent: input.parent ?? null,
      });
      commit((d) => ({ ...d, notes: [note, ...d.notes] }));
      return note;
    },

    updateNote: (id, patch) => {
      const current = get().data.notes.find((n) => n.id === id);
      commit((d) => {
        const next = { ...d, notes: d.notes.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: nowIso() } : n)) };
        return current ? recordVersion(next, "note", id, current.title, current) : next;
      });
    },

    addReminder: (input) => {
      const reminder: Reminder = stamp({
        id: uid(),
        title: input.title,
        message: input.message ?? "",
        remindAt: input.remindAt,
        repeat: input.repeat ?? "none",
        parent: input.parent ?? null,
        done: input.done ?? false,
        lastFiredAt: input.lastFiredAt ?? null,
        firedCount: input.firedCount ?? 0,
      });
      commit((d) => ({ ...d, reminders: [reminder, ...d.reminders] }));
      return reminder;
    },

    addDoc: (input) => {
      const doc: Doc = stamp({
        id: uid(),
        title: input.title,
        body: input.body ?? "",
        tags: input.tags ?? [],
        parent: input.parent ?? null,
        attachments: input.attachments ?? [],
        preview: input.preview ?? "",
        sheets: input.sheets ?? [],
        tables: input.tables ?? [],
      });
      commit((d) => ({ ...d, docs: [doc, ...d.docs] }));
      return doc;
    },

    updateDoc: (id, patch) => {
      const current = get().data.docs.find((x) => x.id === id);
      commit((d) => {
        const next = { ...d, docs: d.docs.map((x) => (x.id === id ? { ...x, ...patch, updatedAt: nowIso() } : x)) };
        return current ? recordVersion(next, "doc", id, current.title, current) : next;
      });
    },

    restoreVersionEntry: (entryId) => {
      const entry = (get().data.versionHistory ?? []).find((item) => item.id === entryId);
      if (!entry) return false;
      let snapshot: unknown;
      try { snapshot = JSON.parse(entry.snapshot); } catch { return false; }
      commit((d) => {
        const collection = COLLECTION[entry.itemType];
        return {
          ...d,
          [collection]: (d[collection] as { id: string }[]).map((item) =>
            item.id === entry.itemId ? (snapshot as { id: string }) : item,
          ),
        };
      });
      return true;
    },

    updateReminder: (id, patch) => {
      const current = get().data.reminders.find((r) => r.id === id);
      commit((d) => {
        const next = { ...d, reminders: d.reminders.map((r) => (r.id === id ? { ...r, ...patch, updatedAt: nowIso() } : r)) };
        return current ? recordVersion(next, "reminder", id, current.title, current) : next;
      });
    },

    updateReminders: (ids, patch) => {
      if (!ids.length) return;
      const idSet = new Set(ids);
      const now = nowIso();
      commit((d) => ({
        ...d,
        reminders: d.reminders.map((r) =>
          idSet.has(r.id) ? { ...r, ...patch, updatedAt: now } : r,
        ),
      }));
    },

    archiveItem: (type, id) =>
      commit((d) => ({
        ...d,
        [COLLECTION[type]]: (d[COLLECTION[type]] as { id: string }[]).map((x) =>
          x.id === id ? { ...x, archivedAt: nowIso() } : x,
        ),
      })),

    archiveItems: (type, ids) => {
      if (!ids.length) return;
      const idSet = new Set(ids);
      const now = nowIso();
      commit((d) => ({
        ...d,
        [COLLECTION[type]]: (d[COLLECTION[type]] as { id: string }[]).map((x) =>
          idSet.has(x.id) ? { ...x, archivedAt: now } : x,
        ),
      }));
    },

    restoreItem: (type, id) =>
      commit((d) => ({
        ...d,
        [COLLECTION[type]]: (d[COLLECTION[type]] as { id: string }[]).map((x) =>
          x.id === id ? { ...x, archivedAt: null } : x,
        ),
      })),

    deleteItem: (type, id) => get().removeItems(type, [id]),

    renameTag: (from, to) => {
      const next = renameTagEverywhere(get().data, from, to);
      if (!next) return false;
      commit(() => next);
      return true;
    },

    removeTag: (tag) => {
      const next = removeTagEverywhere(get().data, tag);
      if (!next) return false;
      commit(() => next);
      return true;
    },

    removeItems: (type, ids) => {
      if (!ids.length) return;
      const idSet = new Set(ids);
      commit((d) => {
        const next: WorkspaceData = {
          ...d,
          [COLLECTION[type]]: (d[COLLECTION[type]] as { id: string }[]).filter((x) => !idSet.has(x.id)),
        };
        if (type === "tool") {
          next.links = next.links.map((l) => ({
            ...l,
            toolIds: l.toolIds.filter((t) => !idSet.has(t)),
          }));
        }
        const detach = (p: ParentRef | null): ParentRef | null =>
          p && p.type === type && idSet.has(p.id) ? null : p;
        const dropDep = (d: ParentRef): boolean => !(d.type === type && idSet.has(d.id));
        next.tasks = next.tasks.map((t) => ({
          ...t,
          parent: detach(t.parent),
          dependencies: type === "task" ? t.dependencies.filter(dropDep) : t.dependencies,
        })) as Task[];
        next.notes = next.notes.map((n) => ({ ...n, parent: detach(n.parent) })) as Note[];
        next.reminders = next.reminders.map((r) => ({ ...r, parent: detach(r.parent) })) as Reminder[];
        next.docs = next.docs.map((doc) => ({ ...doc, parent: detach(doc.parent) })) as Doc[];
        return next;
      });
    },

    // --- Task subtasks & dependencies ---
    addSubtask: (taskId, input) => {
      const title = input.title ?? "Untitled subtask";
      const subtask: Task = stamp({
        id: uid(),
        title,
        details: input.details ?? "",
        status: "todo" as TaskStatus,
        priority: input.priority ?? "medium",
        dueDate: input.dueDate ?? null,
        parent: { type: "task", id: taskId },
        completedAt: null,
        tags: input.tags ?? [],
                subtasks: [],
        dependencies: [],
        recurrence: "none",
        recurrenceGroupId: null,
        timeSpentMinutes: 0,
      });
      commit((d) => ({
        ...d,
        tasks: d.tasks.map((t) =>
          t.id === taskId ? { ...t, subtasks: [...t.subtasks, subtask], updatedAt: nowIso() } : t,
        ),
      }));
      return subtask;
    },

    removeSubtask: (taskId, subtaskId) =>
      commit((d) => ({
        ...d,
        tasks: d.tasks.map((t) =>
          t.id === taskId
            ? { ...t, subtasks: t.subtasks.filter((s) => s.id !== subtaskId), updatedAt: nowIso() }
            : t,
        ),
      })),

    reorderSubtasks: (taskId, subtasks) =>
      commit((d) => ({
        ...d,
        tasks: d.tasks.map((t) =>
          t.id === taskId ? { ...t, subtasks, updatedAt: nowIso() } : t,
        ),
      })),

    toggleTaskDependency: (taskId, depId, enabled) => {
      if (enabled && (taskId === depId || get().data.tasks.find((t) => t.id === taskId)?.dependencies.some((d) => d.id === depId))) {
        return;
      }
      const ref: ParentRef = { type: "task", id: depId };
      const toggle = (task: Task): Task => {
        if (task.id !== taskId) return task;
        const deps = enabled
          ? [...task.dependencies, ref]
          : task.dependencies.filter((d) => d.id !== depId);
        return { ...task, dependencies: deps, updatedAt: nowIso() };
      };
      commit((d) => ({ ...d, tasks: d.tasks.map(toggle) }));
    },

    clearTaskDependencies: (taskId) =>
      commit((d) => ({
        ...d,
        tasks: d.tasks.map((t) =>
          t.id === taskId ? { ...t, dependencies: [], updatedAt: nowIso() } : t,
        ),
      })),
    autoArchiveDoneTasks: () => {
      const { data } = get();
      const days = data.settings.autoArchiveDoneTasksDays;
      if (!days) return 0;
      const cutoff = addDays(today(), -days);
      const due = data.tasks.filter(
        (t) =>
          !t.archivedAt &&
          t.status === "done" &&
          t.completedAt &&
          compareDates(t.completedAt.slice(0, 10), cutoff) <= 0,
      );
      if (!due.length) return 0;
      const ids = new Set(due.map((t) => t.id));
      commit(
        (d) => ({
          ...d,
          tasks: d.tasks.map((t) => (ids.has(t.id) ? { ...t, archivedAt: nowIso() } : t)),
        }),
        false,
      );
      return due.length;
    },
    exportWorkspace: (format, scope) => {
      const data = get().data;
      const include = (t: ItemType) => !scope || scope.length === 0 || scope.includes(t);
      type ExportItem =
        | ({ type: "link" } & LinkItem)
        | ({ type: "tool" } & Tool)
        | ({ type: "task" } & Task)
        | ({ type: "note" } & Note)
        | ({ type: "reminder" } & Reminder)
        | ({ type: "doc" } & Doc);
      const allItems: ExportItem[] = [
        ...(include("link") ? data.links.map((l) => ({ type: "link" as const, ...l })) : []),
        ...(include("tool") ? data.tools.map((t) => ({ type: "tool" as const, ...t })) : []),
        ...(include("task") ? data.tasks.map((t) => ({ type: "task" as const, ...normalizeTask(t) })) : []),
        ...(include("note") ? data.notes.map((n) => ({ type: "note" as const, ...n })) : []),
        ...(include("reminder") ? data.reminders.map((r) => ({ type: "reminder" as const, ...r })) : []),
        ...(include("doc") ? data.docs.map((d) => ({ type: "doc" as const, ...d })) : []),
      ];
      const base = `waymark-export-${today()}`;
      if (format === "json") {
        downloadTextFile(`${base}.json`, serializeWorkspace(data));
        return;
      }
      if (format === "csv") {
        const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
        const header = ["Type", "Title", "URL", "Description", "Due date", "Status", "Tags", "Priority", "Recurrence"];
        const rows = allItems.map((item): string[] => {
          switch (item.type) {
            case "link":
              return [item.type, item.title, item.url, item.description, "", item.status, item.tags.join("; "), "", ""];
            case "tool":
              return [item.type, item.name, item.url, item.description, "", item.status, item.tags.join("; "), "", ""];
            case "task":
              return [item.type, item.title, "", item.details, item.dueDate ?? "", item.status, item.tags.join("; "), item.priority, item.recurrence];
            case "note":
              return [item.type, item.title, "", item.body, "", item.pinned ? "pinned" : "", item.tags.join("; "), "", ""];
            case "reminder":
              return [item.type, item.title, "", item.message, item.remindAt, item.done ? "done" : "pending", "", "", item.repeat];
            case "doc":
              return [
                item.type,
                item.title,
                "",
                [item.body, ...item.tables.map((table) => `${table.name}\n${tableToCsv(table)}`)]
                  .filter(Boolean)
                  .join("\n\n"),
                "",
                item.attachments.map((a) => a.originalName).join("; "),
                item.tags.join("; "),
                "",
                "",
              ];
          }
        });
        const csv = [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
        downloadTextFile(`${base}.csv`, csv, "text/csv");
        return;
      }
      if (format === "md") {
        const lines: string[] = ["# Waymark export", "", `Exported: ${nowIso()}`, ""];
        for (const item of allItems) {
          switch (item.type) {
            case "link":
              lines.push(`## Link: ${item.title}`, "", item.url);
              if (item.description) lines.push("", item.description);
              if (item.tags.length) lines.push("", `Tags: ${item.tags.join(", ")}`);
              lines.push("");
              break;
            case "tool":
              lines.push(`## Tool: ${item.name}`, "");
              if (item.url) lines.push(item.url, "");
              if (item.description) lines.push(item.description, "");
              if (item.tags.length) lines.push(`Tags: ${item.tags.join(", ")}`, "");
              break;
            case "task":
              lines.push(`## Task: ${item.title}`, "");
              if (item.details) lines.push(item.details, "");
              if (item.dueDate) lines.push(`Due: ${item.dueDate}`);
              lines.push(`Status: ${item.status} · Priority: ${item.priority}`);
              if (item.recurrence !== "none") lines.push(`Recurring: ${item.recurrence}`);
              if (item.dependencies.length) lines.push(`Depends on: ${item.dependencies.map((d) => d.id).join(", ")}`);
              if (item.tags.length) lines.push(`Tags: ${item.tags.join(", ")}`);
              if (item.subtasks.length) {
                lines.push("", "Subtasks:");
                for (const s of item.subtasks) lines.push(`- [${s.status === "done" ? "x" : " "}] ${s.title}`);
              }
              lines.push("");
              break;
            case "note":
              lines.push(`## Note: ${item.title}`, "");
              if (item.body) lines.push(item.body, "");
              if (item.tags.length) lines.push(`Tags: ${item.tags.join(", ")}`, "");
              break;
            case "reminder":
              lines.push(`## Reminder: ${item.title}`, "");
              if (item.message) lines.push(item.message, "");
              lines.push(`Remind at: ${item.remindAt}`);
              if (item.repeat !== "none") lines.push(`Repeat: ${item.repeat}`);
              lines.push("");
              break;
            case "doc":
              lines.push(`## Document: ${item.title}`, "");
              if (item.body) lines.push(item.body, "");
              for (const table of item.tables) {
                const markdownCell = (value: string) => value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
                lines.push(`### ${table.name}`, "");
                lines.push(`| ${table.headers.map(markdownCell).join(" | ")} |`);
                lines.push(`| ${table.headers.map(() => "---").join(" | ")} |`);
                for (const row of table.rows)
                  lines.push(`| ${table.headers.map((_, i) => markdownCell(row[i] ?? "")).join(" | ")} |`);
                lines.push("");
              }
              if (item.attachments.length) {
                lines.push("Attachments:");
                for (const a of item.attachments) {
                  const size = a.size ? `, ${a.size} bytes` : "";
                  lines.push(`- ${a.originalName} (${a.format}${size})`);
                }
              }
              if (item.tags.length) lines.push(`Tags: ${item.tags.join(", ")}`, "");
              lines.push("");
              break;
          }
        }
        downloadTextFile(`${base}.md`, lines.join("\n"), "text/markdown");
        return;
      }
    },
    importWorkspace: async (file) => {
      try {
        const text = await file.text();
        const incoming = normalizeWorkspace(parseBackup(text));
        // Merge, never replace: this panel is a second import path, and both
        // paths must be as safe as each other. Replacing stays available from
        // the Backups section, where the choice is explicit.
        const { data, stats } = mergeWorkspaces(get().data, incoming);
        get().replaceAll(data);
        toast.success(`Workspace merged. ${describeMerge(stats)}`);
        return true;
      } catch (err) {
        toast.error("Failed to import file: " + (err instanceof Error ? err.message : String(err)));
        return false;
      }
    },
    setSearchQuery: (patch) =>
      set((s) => ({
        searchQuery: { ...s.searchQuery, ...patch },
      })),
    clearSearch: () =>
      set({ searchQuery: emptySearchQuery(), searchResults: [], searchActive: false }),
    runSearch: () => {
      const { searchQuery, data } = get();
      const results = runUnifiedSearch(searchQuery, data);
      set({ searchResults: results, searchActive: true });
      return results;
    },

    toggleSidebarMode: () =>
      commit((d) => {
        const next =
          d.settings.sidebarMode === "expanded"
            ? "collapsed"
            : d.settings.sidebarMode === "collapsed"
              ? "hidden"
              : "expanded";
        return { ...d, settings: { ...d.settings, sidebarMode: next } };
      }, false),

    /* ---------- Premium: Focus / Pomodoro ---------- */

    startFocusSession: (taskId, title, plannedMinutes = 25) => {
      const { focusSession } = get();
      if (focusSession?.status === "running") return;
      const session: FocusSession = {
        id: `focus-${uid()}`,
        taskId,
        title,
        plannedMinutes,
        elapsedSeconds: 0,
        status: "running",
        breaks: 0,
        startedAt: nowIso(),
        completedAt: null,
      };
      set({ focusSession: session });
    },

    pauseFocusSession: () =>
      set((s) => ({
        focusSession: s.focusSession
          ? { ...s.focusSession, status: "paused" }
          : null,
      })),

    resumeFocusSession: () =>
      set((s) => ({
        focusSession: s.focusSession
          ? { ...s.focusSession, status: "running" }
          : null,
      })),

    tickFocusSession: (seconds) =>
      set((s) => {
        if (!s.focusSession || s.focusSession.status !== "running") return s;
        const next = { ...s.focusSession, elapsedSeconds: s.focusSession.elapsedSeconds + seconds };
        return { focusSession: next };
      }),

    completeFocusSession: () => {
      const { focusSession, data } = get();
      if (!focusSession) return;
      const completed: FocusSession = {
        ...focusSession,
        status: "complete",
        completedAt: nowIso(),
      };
      // Link session to task if applicable
      const elapsedMinutes = Math.round(focusSession.elapsedSeconds / 60);
      const nextTasks = focusSession.taskId
        ? data.tasks.map((t) =>
            t.id === focusSession.taskId
              ? { ...t, updatedAt: nowIso(), timeSpentMinutes: (t.timeSpentMinutes ?? 0) + elapsedMinutes }
              : t,
          )
        : data.tasks;
      const next: WorkspaceData = {
        ...data,
        tasks: nextTasks,
        focusSessions: [completed, ...data.focusSessions].slice(0, 500),
      };
      set({ data: next, focusSession: null });
      persist(next);
    },
    discardFocusSession: () => set({ focusSession: null }),

    /* ---------- Premium: Journal ---------- */

    journalEntryForDate: (date) => {
      const { data } = get();
      return data.journalEntries.find((e) => e.date === date);
    },

    saveJournalEntry: (entry) => {
      const { data } = get();
      const now = nowIso();
      const existing = data.journalEntries.find((e) => e.date === entry.date);
      const nextEntry: JournalEntry = existing
        ? { ...existing, ...entry, updatedAt: now }
        : {
            id: `journal-${uid()}`,
            date: entry.date,
            title: entry.title || "",
            body: entry.body || "",
            mood: entry.mood ?? "okay",
            tags: entry.tags ?? [],
            createdAt: now,
            updatedAt: now,
          };
      const next: WorkspaceData = {
        ...data,
        journalEntries: existing
          ? data.journalEntries.map((e) => (e.date === entry.date ? nextEntry : e))
          : [nextEntry, ...data.journalEntries],
      };
      set({ data: next });
      persist(next);
    },

    /* ---------- Premium: Tool Comparison ---------- */

    addToolComparison: (input) => {
      const { data } = get();
      const now = nowIso();
      const comparison: ToolComparison = {
        id: `compare-${uid()}`,
        name: input.name || `Comparison ${new Date().toLocaleDateString()}`,
        toolA: input.toolA,
        toolB: input.toolB,
        criteria: input.criteria ?? [],
        scores: input.scores ?? {},
        notes: input.notes ?? "",
        winner: input.winner ?? null,
        createdAt: now,
        updatedAt: now,
      };
      const next: WorkspaceData = {
        ...data,
        toolComparisons: [comparison, ...data.toolComparisons].slice(0, 500),
      };
      set({ data: next });
      persist(next);
      return comparison;
    },

    updateToolComparison: (id, patch) => {
      const { data } = get();
      const next: WorkspaceData = {
        ...data,
        toolComparisons: data.toolComparisons.map((c) =>
          c.id === id ? { ...c, ...patch, updatedAt: nowIso() } : c,
        ),
      };
      set({ data: next });
      persist(next);
    },

        deleteToolComparison: (id) => {
      const { data } = get();
      const next: WorkspaceData = {
        ...data,
        toolComparisons: data.toolComparisons.filter((c) => c.id !== id),
      };
      set({ data: next });
      persist(next);
    },

    addHabit: (input) => {
      const now = nowIso();
      const habit: Habit = {
        id: `habit-${uid()}`,
        name: input.name,
        description: input.description ?? "",
        color: input.color ?? "var(--signal)",
        targetPerWeek: input.targetPerWeek ?? 3,
        checks: [],
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
      };
      const next: WorkspaceData = { ...get().data, habits: [habit, ...get().data.habits] };
      set({ data: next });
      persist(next);
      return habit;
    },

    updateHabit: (id, patch) => {
      const next: WorkspaceData = {
        ...get().data,
        habits: get().data.habits.map((h) => (h.id === id ? { ...h, ...patch, updatedAt: nowIso() } : h)),
      };
      set({ data: next });
      persist(next);
    },

    toggleHabitCheck: (habitId, date) => {
      const next: WorkspaceData = {
        ...get().data,
        habits: get().data.habits.map((h) => {
          if (h.id !== habitId) return h;
          const existing = h.checks.find((c) => c.date === date);
          const checks = existing
            ? h.checks.map((c) => (c.date === date ? { ...c, done: !c.done } : c))
            : [...h.checks, { date, done: true }];
          return { ...h, checks, updatedAt: nowIso() };
        }),
      };
      set({ data: next });
      persist(next);
    },

    deleteHabit: (id) => {
      const next: WorkspaceData = { ...get().data, habits: get().data.habits.filter((h) => h.id !== id) };
      set({ data: next });
      persist(next);
    },
  };
});
export function useActiveLinks(): LinkItem[] {
  return useStore((s) => s.data.links).filter((l) => !l.archivedAt);
}

/* ---------- Tag aggregation & bulk tag edits ---------- */

export interface TagInfo {
  name: string;
  counts: { link: number; tool: number; note: number; doc: number };
  total: number;
}

/** Aggregate tag usage across links, tools, notes and docs (archived items excluded). */
export function collectTags(data: WorkspaceData): TagInfo[] {
  const map = new Map<string, TagInfo["counts"]>();
  const displayNames = new Map<string, string>();
  const bump = (name: string, kind: keyof TagInfo["counts"]) => {
    const cleaned = name.trim();
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (!displayNames.has(key)) displayNames.set(key, cleaned);
    let c = map.get(key);
    if (!c) {
      c = { link: 0, tool: 0, note: 0, doc: 0 };
      map.set(key, c);
    }
    c[kind] += 1;
  };
  for (const l of data.links) {
    if (l.archivedAt) continue;
    for (const t of l.tags) bump(t, "link");
  }
  for (const t of data.tools) {
    if (t.archivedAt) continue;
    for (const tag of t.tags) bump(tag, "tool");
  }
  for (const n of data.notes) {
    if (n.archivedAt) continue;
    for (const t of n.tags) bump(t, "note");
  }
  for (const d of data.docs) {
    if (d.archivedAt) continue;
    for (const t of d.tags) bump(t, "doc");
  }
  return [...map.entries()]
    .map(([key, counts]) => {
      const total = counts.link + counts.tool + counts.note + counts.doc;
      return { name: displayNames.get(key) ?? key, counts, total };
    })
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

/**
 * Rename a tag everywhere (case-insensitive match) in a single undoable
 * commit. Applies to links, tools, notes and documents. Returns true if anything changed.
 */
export function renameTagEverywhere(data: WorkspaceData, from: string, to: string): WorkspaceData | null {
  const target = to.trim();
  if (!target) return null;
  const lower = from.toLowerCase();
  const has = (tags: string[]) => tags.some((t) => t.toLowerCase() === lower);
  const changed =
    data.links.some((l) => has(l.tags)) ||
    data.tools.some((t) => has(t.tags)) ||
    data.notes.some((n) => has(n.tags)) ||
    data.docs.some((d) => has(d.tags));
  if (!changed) return null;
  const map = (tags: string[]) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const t of tags) {
      const next = t.toLowerCase() === lower ? target : t;
      const key = next.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(next);
    }
    return out;
  };
  return {
    ...data,
    links: data.links.map((l) => (has(l.tags) ? { ...l, tags: map(l.tags) } : l)),
    tools: data.tools.map((t) => (has(t.tags) ? { ...t, tags: map(t.tags) } : t)),
    notes: data.notes.map((n) => (has(n.tags) ? { ...n, tags: map(n.tags) } : n)),
    docs: data.docs.map((d) => (has(d.tags) ? { ...d, tags: map(d.tags) } : d)),
  };
}

/**
 * Remove a tag everywhere (case-insensitive match) in a single undoable
 * commit. Returns the new workspace, or null if nothing changed.
 */
export function removeTagEverywhere(data: WorkspaceData, tag: string): WorkspaceData | null {
  const lower = tag.toLowerCase();
  const has = (tags: string[]) => tags.some((t) => t.toLowerCase() === lower);
  const changed =
    data.links.some((l) => has(l.tags)) ||
    data.tools.some((t) => has(t.tags)) ||
    data.notes.some((n) => has(n.tags)) ||
    data.docs.some((d) => has(d.tags));
  if (!changed) return null;
  const map = (tags: string[]) => tags.filter((t) => t.toLowerCase() !== lower);
  return {
    ...data,
    links: data.links.map((l) => (has(l.tags) ? { ...l, tags: map(l.tags) } : l)),
    tools: data.tools.map((t) => (has(t.tags) ? { ...t, tags: map(t.tags) } : t)),
    notes: data.notes.map((n) => (has(n.tags) ? { ...n, tags: map(n.tags) } : n)),
    docs: data.docs.map((d) => (has(d.tags) ? { ...d, tags: map(d.tags) } : d)),
  };
}
