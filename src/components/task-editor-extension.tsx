import { useEffect, useRef, useState } from "react";
import { ListChecks, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import type { Task, TaskStatus, Priority, TaskRecurrence } from "@/lib/types";
import { PRIORITIES, TASK_RECURRENCES, TASK_STATUSES } from "@/lib/types";
import { uid, nowIso } from "@/lib/id";
import { Modal, Field, btnPrimary, btnGhost, inputCls, AutoTextarea, Select, TagInput } from "./common";
import { AIWritingMenu, type WritingAdapter } from "./ai/ai-writing-menu";

export function TaskEditor({
  open,
  onOpenChange,
  taskId,
  defaultTitle,
  defaultDetails,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  taskId?: string | undefined;
  defaultTitle?: string | undefined;
  defaultDetails?: string | undefined;
}) {
  const addTask = useStore((s) => s.addTask);
  const updateTask = useStore((s) => s.updateTask);
  const addNote = useStore((s) => s.addNote);
  const detailsRef = useRef<HTMLTextAreaElement | null>(null);
  const allTasks = useStore((s) => s.data.tasks);
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [status, setStatus] = useState<TaskStatus>("todo");
  const [priority, setPriority] = useState<Priority>("medium");
  const [dueDate, setDueDate] = useState("");
  const [recurrence, setRecurrence] = useState<TaskRecurrence>("none");
  const [tags, setTags] = useState<string[]>([]);
  const [deps, setDeps] = useState<string[]>([]);
  const [subtasks, setSubtasks] = useState<{ id: string; title: string }[]>([]);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState("");
  const [error, setError] = useState("");

  const editing = !!taskId;

  useEffect(() => {
    if (open) {
      if (taskId) {
        const task = useStore.getState().data.tasks.find((t) => t.id === taskId);
        if (task) {
          setTitle(task.title);
          setDetails(task.details);
          setStatus(task.status);
          setPriority(task.priority);
          setDueDate(task.dueDate || "");
          setRecurrence(task.recurrence || "none");
          setTags(task.tags ?? []);
          setDeps(task.dependencies?.map((d) => d.id) ?? []);
          setSubtasks(task.subtasks?.map((s) => ({ id: s.id, title: s.title })) ?? []);
        }
      } else {
        setTitle(defaultTitle || "");
        setDetails(defaultDetails || "");
        setStatus("todo");
        setPriority("medium");
        setDueDate("");
        setRecurrence("none");
        setTags([]);
        setDeps([]);
        setSubtasks([]);
      }
      setNewSubtaskTitle("");
      setError("");
    }
  }, [open, taskId, defaultTitle, defaultDetails]);

  const buildSubtasks = (parentId: string | null, existing: Task[]): Task[] =>
    subtasks.map((s) => {
      const prev = existing.find((x) => x.id === s.id);
      if (prev) return { ...prev, title: s.title, updatedAt: nowIso() };
      return {
        id: s.id,
        title: s.title,
        details: "",
        status: "todo",
        priority: "medium",
        dueDate: null,
        parent: parentId ? { type: "task", id: parentId } : null,
        completedAt: null,
        tags: [],
        subtasks: [],
                dependencies: [],
        recurrence: "none",
        recurrenceGroupId: null,
        timeSpentMinutes: 0,
        createdAt: nowIso(),
        updatedAt: nowIso(),
        archivedAt: null,
      };
    });

  const save = () => {
    if (!title.trim()) { setError("Title is required."); return; }
    const payload = {
      title: title.trim(),
      details: details.trim(),
      status,
      priority,
      dueDate: dueDate || null,
      recurrence,
      tags,
      dependencies: deps.map((id) => ({ type: "task" as const, id })),
    };
    if (editing && taskId) {
      const existing = useStore.getState().data.tasks.find((t) => t.id === taskId);
      updateTask(taskId, { ...payload, subtasks: buildSubtasks(taskId, existing?.subtasks ?? []) });
    } else {
      addTask({ ...payload, subtasks: buildSubtasks(null, []) });
    }
    onOpenChange(false);
  };

  const addSubtask = () => {
    const t = newSubtaskTitle.trim();
    if (!t) return;
    setSubtasks([...subtasks, { id: uid(), title: t }]);
    setNewSubtaskTitle("");
  };

  const removeSubtask = (id: string) => {
    setSubtasks(subtasks.filter((s) => s.id !== id));
  };

  const detailsAdapter: WritingAdapter = {
    kind: "note",
    surface: "task",
    title: title.trim() || "New task",
    ...(taskId ? { itemId: taskId } : {}),
    tags,
    getText: () => details,
    getSelection: () => {
      const el = detailsRef.current;
      if (!el) return null;
      const start = el.selectionStart ?? 0;
      const end = el.selectionEnd ?? 0;
      return end > start ? { start, end } : null;
    },
    getEditor: () => detailsRef.current,
    replaceRange: ({ start, end }, text) =>
      setDetails((current) => current.slice(0, start) + text + current.slice(end)),
    replaceAll: (text) => setDetails(text),
    append: (text) => setDetails((current) => `${current}${current.trim() ? "\n\n" : ""}${text}`),
    keepAsNew: (text) => {
      addNote({ title: `${title.trim() || "Task"} (AI)`, body: text, tags: [...tags, "ai"] });
      toast.success("Saved as a new note");
    },
    keepAsNewLabel: "Keep as a new note",
    field: "details",
    setTitle,
    getTitle: () => title,
    suggestions: [
      "What is the smallest first step?",
      "What could block this, and what would I do then?",
      "How would I split this into two sittings?",
    ],
  };

  const depOptions = allTasks.filter((t) => t.id !== taskId && !t.archivedAt && !deps.includes(t.id));

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={editing ? "Edit task" : "New task"}>
      <div className="space-y-3">
        <Field label="Title">
          <AutoTextarea value={title} onChange={setTitle} minRows={1} placeholder="What needs to be done?" />
        </Field>

        <Field label="Details">
          <div className="mb-2 flex justify-end">
            <AIWritingMenu adapter={detailsAdapter} />
          </div>
          <AutoTextarea
            textareaRef={detailsRef}
            value={details}
            onChange={setDetails}
            minRows={3}
            placeholder="Additional details… — or let the AI draft them from the title"
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Status">
            <Select value={status} onChange={setStatus} options={TASK_STATUSES.map((s) => ({ value: s.value, label: s.label }))} />
          </Field>
          <Field label="Priority">
            <Select value={priority} onChange={setPriority} options={PRIORITIES.map((p) => ({ value: p.value, label: p.label }))} />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Due date">
            <input type="date" className={inputCls} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
          <Field label="Recurring">
            <Select value={recurrence} onChange={setRecurrence} options={TASK_RECURRENCES.map((r) => ({ value: r.value, label: r.label }))} />
          </Field>
        </div>

        <Field label="Tags (optional)">
          <TagInput tags={tags} onChange={setTags} />
        </Field>

        <div className="border-t border-border pt-3">
          <h4 className="flex items-center gap-1.5 text-sm font-medium mb-2">
            <ListChecks className="h-3.5 w-3.5 text-signal" />
            Subtasks
          </h4>
          {subtasks.length === 0 && <p className="text-xs text-muted-foreground mb-2">No subtasks yet. Add one below.</p>}
          <div className="space-y-1">
            {subtasks.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-2">
                <span className="text-sm text-muted-foreground">{s.title}</span>
                <button onClick={() => removeSubtask(s.id)} className="text-muted-foreground hover:text-destructive" aria-label={`Remove subtask ${s.title}`}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="flex gap-2 mt-2">
            <input
              value={newSubtaskTitle}
              onChange={(e) => setNewSubtaskTitle(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSubtask(); } }}
              placeholder="Subtask title"
              className={inputCls}
            />
            <button className={btnPrimary} onClick={addSubtask} aria-label="Add subtask">
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="border-t border-border pt-3">
          <h4 className="flex items-center gap-1.5 text-sm font-medium mb-2">
            <ListChecks className="h-3.5 w-3.5 text-signal" />
            Dependencies (block until complete)
          </h4>
          <p className="text-xs text-muted-foreground mb-2">Tasks that must be completed before this one can start.</p>
          {deps.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {deps.map((id) => {
                const dep = allTasks.find((t) => t.id === id);
                return (
                  <span key={id} className="flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                    {dep?.title ?? "Unknown task"}
                    <button onClick={() => setDeps(deps.filter((d) => d !== id))} aria-label="Remove dependency" className="hover:text-destructive">
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                );
              })}
            </div>
          )}
          {depOptions.length > 0 && (
            <Select
              value=""
              onChange={(id) => { if (id) setDeps([...deps, id]); }}
              options={[{ value: "", label: "Add a dependency…" }, ...depOptions.map((t) => ({ value: t.id, label: t.title }))]}
            />
          )}
        </div>

        {error && <p className="text-xs text-destructive">{error}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <button className={btnGhost} onClick={() => onOpenChange(false)}>Cancel</button>
          <button className={btnPrimary} onClick={save}>{editing ? "Save changes" : "Create task"}</button>
        </div>
      </div>
    </Modal>
  );
}
