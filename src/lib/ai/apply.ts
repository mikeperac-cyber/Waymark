/**
 * Write AI results into the workspace.
 *
 * Every mutation here is a single store commit, so the existing undo stack
 * reverses the whole result in one step. That is what makes it safe to offer
 * apply buttons: the user can always take the change back.
 */
import { toast } from "sonner";
import { useStore } from "../store";
import { nowIso } from "../id";
import { today } from "../dates";
import { uid } from "../id";
import type { Doc, ItemType, Note, Task, Tool } from "../types";

/** Success toast with an Undo action wired to the store's undo stack. */
export function undoableToast(message: string): void {
  toast.success(message, {
    action: {
      label: "Undo",
      onClick: () => useStore.getState().undo(),
    },
  });
}

export type EnrichTarget =
  | { type: "link"; id: string; tags: string[] }
  | { type: "tool"; id: string; tags: string[] }
  | { type: "note"; id: string; tags: string[] }
  | { type: "doc"; id: string; tags: string[] };

/** Merge generated tags into an item and write the summary where it fits. */
export function applyEnrich(target: EnrichTarget, summary: string, tags: string[]): void {
  const store = useStore.getState();
  const merged = [...new Set([...target.tags, ...tags.map((t) => t.trim().toLowerCase()).filter(Boolean)])].slice(0, 12);
  if (target.type === "link") store.updateLink(target.id, { tags: merged, description: summary });
  else if (target.type === "tool") store.updateTool(target.id, { tags: merged, description: summary });
  else if (target.type === "note") store.updateNote(target.id, { tags: merged });
  else store.updateDoc(target.id, { tags: merged });
  undoableToast(`Updated the ${target.type}`);
}

function newSubtask(title: string, details = ""): Task {
  const now = nowIso();
  return {
    id: uid(),
    title,
    details,
    status: "todo",
    priority: "medium",
    dueDate: null,
    parent: null,
    completedAt: null,
    subtasks: [],
    dependencies: [],
    recurrence: "none",
    recurrenceGroupId: null,
    tags: [],
    timeSpentMinutes: 0,
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
  };
}

/** Append subtasks under a task in one undoable commit. */
export function applyBreakdown(taskId: string, subtasks: { title: string; details?: string }[]): number {
  const store = useStore.getState();
  const data = store.data;
  const cleaned = subtasks
    .map((s) => ({ title: s.title.trim(), details: (s.details ?? "").trim() }))
    .filter((s) => s.title)
    .slice(0, 10);
  if (!cleaned.length) return 0;
  const added = cleaned.map((s) => newSubtask(s.title, s.details));
  store.replaceAll({
    ...data,
    tasks: data.tasks.map((t) =>
      t.id === taskId ? { ...t, subtasks: [...t.subtasks, ...added], updatedAt: nowIso() } : t,
    ),
  });
  undoableToast(`Added ${added.length} subtask${added.length === 1 ? "" : "s"}`);
  return added.length;
}

/** Create tasks for plan slots that are not already one of the user's tasks. */
export function applyPlan(plan: { time: string; title: string; why?: string; taskId?: string | null }[]): number {
  const store = useStore.getState();
  const data = store.data;
  const slots = plan.filter((slot) => !slot.taskId && slot.title.trim());
  if (!slots.length) {
    toast.info("Every slot is already one of your tasks.");
    return 0;
  }
  const created = slots.slice(0, 12).map((slot) => {
    const task = newSubtask(slot.title.trim(), [slot.why, `Planned for ${slot.time}`].filter(Boolean).join(" · "));
    return { ...task, dueDate: today(), tags: ["planned"] };
  });
  store.replaceAll({ ...data, tasks: [...created, ...data.tasks] });
  undoableToast(`Added ${created.length} planned task${created.length === 1 ? "" : "s"}`);
  return created.length;
}

/** Save an AI result to the workspace history (not a note, not undoable). */
export function saveAIResult(feature: string, title: string, body: string): void {
  const store = useStore.getState();
  const ai = store.data.settings.ai;
  store.addAIOutput({
    feature,
    title: title.slice(0, 120) || "AI result",
    body,
    providerId: ai.providerId,
    model: ai.perFeatureModel?.[feature] || ai.model,
  });
  toast.success("Saved to AI history");
}

/** Types that can run inline actions from an item card. */
export const INLINE_TYPES: ItemType[] = ["link", "tool", "task", "note", "doc"];

/** Narrow helper so the inline UI can read an item's text without knowing its type. */
export function itemText(data: {
  links: { id: string; url: string; description: string }[];
  tools: { id: string; url: string; description: string; category: string }[];
  tasks: { id: string; details: string }[];
  notes: { id: string; body: string }[];
  docs: { id: string; body: string; preview: string }[];
}, type: ItemType, id: string): string {
  if (type === "link") {
    const link = data.links.find((l) => l.id === id);
    return [link?.url, link?.description].filter(Boolean).join("\n");
  }
  if (type === "tool") {
    const tool = data.tools.find((t) => t.id === id) as Tool | undefined;
    return [tool?.url, tool?.description, tool?.category].filter(Boolean).join("\n");
  }
  if (type === "task") {
    const task = data.tasks.find((t) => t.id === id) as Task | undefined;
    return [task?.details, ...(task?.subtasks ?? []).map((s) => s.title)].filter(Boolean).join("\n");
  }
  if (type === "note") {
    const note = data.notes.find((n) => n.id === id) as Note | undefined;
    return note?.body ?? "";
  }
  if (type === "doc") {
    const doc = data.docs.find((d) => d.id === id) as Doc | undefined;
    return [doc?.body, doc?.preview].filter(Boolean).join("\n");
  }
  return "";
}
