import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { LinkItem, Tool, Task, Note, Reminder, Doc, ParentRef, Table } from "@/lib/types";
import { LINK_STATUSES, TOOL_STATUSES, PRIORITIES, REPEATS, TASK_STATUSES } from "@/lib/types";
import { coerceUrl, guessTitle } from "@/lib/url";
import { toLocalInput, fromLocalInput } from "@/lib/dates";
import { useStore } from "@/lib/store";
import { bridge, type PickedFile } from "@/lib/platform";
import { emptyTable } from "@/lib/tables";
import { cn } from "@/lib/utils";
import { TableEditor } from "./table-editor";
import { AIWritingMenu, type WritingAdapter } from "./ai/ai-writing-menu";
import { AITableMenu } from "./ai/ai-table-menu";
import { mergeTableProposal } from "@/lib/ai/table-merge";
import { Modal, Field, TagInput, Select, btnPrimary, btnGhost, inputCls, labelCls } from "./common";

/* ---------- Parent picker ---------- */

function ParentPicker({
  value,
  onChange,
}: {
  value: ParentRef | null;
  onChange: (p: ParentRef | null) => void;
}) {
  const tools = useStore((s) => s.data.tools).filter((t) => !t.archivedAt);
  const links = useStore((s) => s.data.links).filter((l) => !l.archivedAt);
  const docs = useStore((s) => s.data.docs).filter((d) => !d.archivedAt);
  const current = value ? `${value.type}:${value.id}` : "";
  return (
    <Field label="Attached to">
      <select
        className={inputCls}
        value={current}
        onChange={(e) => {
          const v = e.target.value;
          if (!v) return onChange(null);
          const [type, id] = v.split(":");
          if (id && (type === "tool" || type === "link" || type === "task" || type === "doc")) onChange({ type, id });
        }}
      >
        <option value="">Nothing</option>
        {tools.length > 0 && (
          <optgroup label="Tools">
            {tools.map((t) => (
              <option key={t.id} value={`tool:${t.id}`}>
                {t.name}
              </option>
            ))}
          </optgroup>
        )}
        {links.length > 0 && (
          <optgroup label="Links">
            {links.slice(0, 100).map((l) => (
              <option key={l.id} value={`link:${l.id}`}>
                {l.title}
              </option>
            ))}
          </optgroup>
        )}
        {docs.length > 0 && (
          <optgroup label="Documents">
            {docs.slice(0, 100).map((d) => (
              <option key={d.id} value={`doc:${d.id}`}>
                {d.title}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </Field>
  );
}

/* ---------- Link dialog ---------- */

export function LinkDialog({
  open,
  onOpenChange,
  link,
  defaultUrl,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  link?: LinkItem | null;
  defaultUrl?: string | undefined;
}) {
  const addLink = useStore((s) => s.addLink);
  const updateLink = useStore((s) => s.updateLink);
  const addNote = useStore((s) => s.addNote);
  const descriptionRef = useRef<HTMLTextAreaElement | null>(null);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [status, setStatus] = useState<LinkItem["status"]>("inbox");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setUrl(link?.url ?? defaultUrl ?? "");
    setTitle(link?.title ?? "");
    setDescription(link?.description ?? "");
    setTags(link?.tags ?? []);
    setStatus(link?.status ?? "inbox");
    setError("");
  }, [open, link, defaultUrl]);

  const save = () => {
    const coerced = coerceUrl(url);
    if (!coerced) {
      setError("That doesn't look like a web address.");
      return;
    }
    const payload = {
      url: coerced,
      title: title.trim() || guessTitle(coerced),
      description: description.trim(),
      tags,
      status,
    };
    if (link) updateLink(link.id, payload);
    else addLink(payload);
    onOpenChange(false);
  };

  const writingAdapter: WritingAdapter = {
    kind: "doc",
    surface: "link",
    title: title.trim() || "Saved link",
    ...(link ? { itemId: link.id } : {}),
    tags,
    getText: () => description,
    getSelection: () => {
      const el = descriptionRef.current;
      if (!el) return null;
      return el.selectionEnd > el.selectionStart ? { start: el.selectionStart, end: el.selectionEnd } : null;
    },
    getEditor: () => descriptionRef.current,
    replaceRange: ({ start, end }, text) =>
      setDescription((current) => current.slice(0, start) + text + current.slice(end)),
    replaceAll: (text) => setDescription(text),
    append: (text) => setDescription((current) => `${current}${current.trim() ? "\n\n" : ""}${text}`),
    keepAsNew: (text) => {
      addNote({ title: `${title.trim() || "Link note"} (AI)`, body: text, tags: [...tags, "ai"] });
      toast.success("Saved as a new note");
    },
    keepAsNewLabel: "Keep as a new note",
    field: "description",
    setTitle,
    getTitle: () => title,
    suggestions: [
      "What is this link actually worth keeping for?",
      "Write a one-line summary I could paste to a colleague.",
      "What should I do with this?",
    ],
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={link ? "Edit link" : "Save a link"}>
      <div className="space-y-3">
        <Field label="Address">
          <input
            className={inputCls}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://…"
            autoFocus
            onKeyDown={(e) => e.key === "Enter" && save()}
          />
          {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
        </Field>
        <Field label="Title">
          <input
            className={inputCls}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Leave blank to guess from the address"
          />
        </Field>
        <Field label="Notes about this link">
          <div className="mb-2 flex justify-end">
            <AIWritingMenu adapter={writingAdapter} />
          </div>
          <textarea
            ref={descriptionRef}
            className={inputCls}
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Status">
            <Select
              value={status}
              onChange={setStatus}
              options={LINK_STATUSES.map((s) => ({ value: s.value, label: s.label }))}
            />
          </Field>
          <Field label="Tags">
            <TagInput tags={tags} onChange={setTags} />
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button className={btnGhost} onClick={() => onOpenChange(false)}>
            Close
          </button>
          <button className={btnPrimary} onClick={save}>
            {link ? "Save changes" : "Save link"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------- Tool dialog ---------- */

export function ToolDialog({
  open,
  onOpenChange,
  tool,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tool?: Tool | null;
}) {
  const addTool = useStore((s) => s.addTool);
  const updateTool = useStore((s) => s.updateTool);
  const addNote = useStore((s) => s.addNote);
  const descriptionRef = useRef<HTMLTextAreaElement | null>(null);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [status, setStatus] = useState<Tool["status"]>("idea");
  const [cost, setCost] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(tool?.name ?? "");
    setUrl(tool?.url ?? "");
    setDescription(tool?.description ?? "");
    setCategory(tool?.category ?? "");
    setTags(tool?.tags ?? []);
    setStatus(tool?.status ?? "idea");
    setCost(tool?.cost ?? "");
    setError("");
  }, [open, tool]);

  const save = () => {
    if (!name.trim()) {
      setError("Give the tool a name.");
      return;
    }
    const payload = {
      name: name.trim(),
      url: url.trim() ? (coerceUrl(url) ?? url.trim()) : "",
      description: description.trim(),
      category: category.trim(),
      tags,
      status,
      cost: cost.trim(),
    };
    if (tool) updateTool(tool.id, payload);
    else addTool(payload);
    onOpenChange(false);
  };

  const writingAdapter: WritingAdapter = {
    kind: "doc",
    surface: "tool",
    title: name.trim() || "New tool",
    ...(tool ? { itemId: tool.id } : {}),
    tags,
    getText: () => description,
    getSelection: () => {
      const el = descriptionRef.current;
      if (!el) return null;
      return el.selectionEnd > el.selectionStart ? { start: el.selectionStart, end: el.selectionEnd } : null;
    },
    getEditor: () => descriptionRef.current,
    replaceRange: ({ start, end }, text) =>
      setDescription((current) => current.slice(0, start) + text + current.slice(end)),
    replaceAll: (text) => setDescription(text),
    append: (text) => setDescription((current) => `${current}${current.trim() ? "\n\n" : ""}${text}`),
    keepAsNew: (text) => {
      addNote({ title: `${name.trim() || "Tool"} (AI)`, body: text, tags: [...tags, "ai"] });
      toast.success("Saved as a new note");
    },
    keepAsNewLabel: "Keep as a new note",
    field: "description",
    setTitle: setName,
    getTitle: () => name,
    suggestions: [
      "What problem does this tool solve for me?",
      "What should I check before adopting it?",
      "Is this worth the cost?",
    ],
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={tool ? "Edit tool" : "Add a tool"}>
      <div className="space-y-3">
        <Field label="Name">
          <input
            className={inputCls}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
            onKeyDown={(e) => e.key === "Enter" && save()}
          />
          {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
        </Field>
        <Field label="Website">
          <input
            className={inputCls}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://…"
          />
        </Field>
        <Field label="What is it for?">
          <div className="mb-2 flex justify-end">
            <AIWritingMenu adapter={writingAdapter} />
          </div>
          <textarea
            ref={descriptionRef}
            className={inputCls}
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <input
              className={inputCls}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="e.g. Design, Dev, Writing"
            />
          </Field>
          <Field label="Cost">
            <input
              className={inputCls}
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              placeholder="Free, $10/mo…"
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Status">
            <Select
              value={status}
              onChange={setStatus}
              options={TOOL_STATUSES.map((s) => ({ value: s.value, label: s.label }))}
            />
          </Field>
          <Field label="Tags">
            <TagInput tags={tags} onChange={setTags} />
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button className={btnGhost} onClick={() => onOpenChange(false)}>
            Close
          </button>
          <button className={btnPrimary} onClick={save}>
            {tool ? "Save changes" : "Add tool"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------- Task dialog ---------- */

export function TaskDialog({
  open,
  onOpenChange,
  task,
  defaultParent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task?: Task | null;
  defaultParent?: ParentRef | null;
}) {
  const addTask = useStore((s) => s.addTask);
  const updateTask = useStore((s) => s.updateTask);
  const addNote = useStore((s) => s.addNote);
  const detailsRef = useRef<HTMLTextAreaElement | null>(null);
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [priority, setPriority] = useState<Task["priority"]>("medium");
  const [status, setStatus] = useState<Task["status"]>("todo");
  const [dueDate, setDueDate] = useState("");
  const [parent, setParent] = useState<ParentRef | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setTitle(task?.title ?? "");
    setDetails(task?.details ?? "");
    setPriority(task?.priority ?? "medium");
    setStatus(task?.status ?? "todo");
    setDueDate(task?.dueDate ?? "");
    setParent(task?.parent ?? defaultParent ?? null);
    setError("");
  }, [open, task, defaultParent]);

  const save = () => {
    if (!title.trim()) {
      setError("Give the task a title.");
      return;
    }
    const payload = {
      title: title.trim(),
      details: details.trim(),
      priority,
      status,
      dueDate: dueDate || null,
      parent,
    };
    if (task) updateTask(task.id, payload);
    else addTask(payload);
    onOpenChange(false);
  };

  const writingAdapter: WritingAdapter = {
    kind: "note",
    surface: "task",
    title: title.trim() || "New task",
    ...(task ? { itemId: task.id } : {}),
    tags: task?.tags ?? [],
    ...(parent ? { parent } : {}),
    getText: () => details,
    getSelection: () => {
      const el = detailsRef.current;
      if (!el) return null;
      return el.selectionEnd > el.selectionStart ? { start: el.selectionStart, end: el.selectionEnd } : null;
    },
    getEditor: () => detailsRef.current,
    replaceRange: ({ start, end }, text) =>
      setDetails((current) => current.slice(0, start) + text + current.slice(end)),
    replaceAll: (text) => setDetails(text),
    append: (text) => setDetails((current) => `${current}${current.trim() ? "\n\n" : ""}${text}`),
    keepAsNew: (text) => {
      addNote({ title: `${title.trim() || "Task"} (AI)`, body: text, tags: [...(task?.tags ?? []), "ai"] });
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

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={task ? "Edit task" : "New task"}>
      <div className="space-y-3">
        <Field label="Title">
          <input
            className={inputCls}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            autoFocus
            onKeyDown={(e) => e.key === "Enter" && save()}
          />
          {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
        </Field>
        <Field label="Details">
          <div className="mb-2 flex justify-end">
            <AIWritingMenu adapter={writingAdapter} />
          </div>
          <textarea
            ref={detailsRef}
            className={inputCls}
            rows={4}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Steps, links, what done looks like — or let the AI draft them"
          />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Priority">
            <Select
              value={priority}
              onChange={setPriority}
              options={PRIORITIES.map((p) => ({ value: p.value, label: p.label }))}
            />
          </Field>
          <Field label="Status">
            <Select
              value={status}
              onChange={setStatus}
              options={TASK_STATUSES.map((s) => ({ value: s.value, label: s.label }))}
            />
          </Field>
          <Field label="Due date">
            <input
              type="date"
              className={inputCls}
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </Field>
        </div>
        <ParentPicker value={parent} onChange={setParent} />
        <div className="flex justify-end gap-2 pt-1">
          <button className={btnGhost} onClick={() => onOpenChange(false)}>
            Close
          </button>
          <button className={btnPrimary} onClick={save}>
            {task ? "Save changes" : "Add task"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------- Reminder dialog ---------- */

export function ReminderDialog({
  open,
  onOpenChange,
  reminder,
  defaultParent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reminder?: Reminder | null;
  defaultParent?: ParentRef | null;
}) {
  const addReminder = useStore((s) => s.addReminder);
  const updateReminder = useStore((s) => s.updateReminder);
  const addNote = useStore((s) => s.addNote);
  const messageRef = useRef<HTMLTextAreaElement | null>(null);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [when, setWhen] = useState("");
  const [repeat, setRepeat] = useState<Reminder["repeat"]>("none");
  const [parent, setParent] = useState<ParentRef | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setTitle(reminder?.title ?? "");
    setMessage(reminder?.message ?? "");
    setWhen(
      toLocalInput(reminder?.remindAt) ||
        toLocalInput(new Date(Date.now() + 3600_000).toISOString()),
    );
    setRepeat(reminder?.repeat ?? "none");
    setParent(reminder?.parent ?? defaultParent ?? null);
    setError("");
  }, [open, reminder, defaultParent]);

  const save = () => {
    if (!title.trim()) {
      setError("Give the reminder a title.");
      return;
    }
    const iso = fromLocalInput(when);
    if (!iso) {
      setError("Pick a date and time.");
      return;
    }
    const payload = {
      title: title.trim(),
      message: message.trim(),
      remindAt: iso,
      repeat,
      parent,
    };
    if (reminder) updateReminder(reminder.id, payload);
    else addReminder(payload);
    onOpenChange(false);
  };

  const writingAdapter: WritingAdapter = {
    kind: "note",
    surface: "reminder",
    title: title.trim() || "New reminder",
    ...(reminder ? { itemId: reminder.id } : {}),
    ...(parent ? { parent } : {}),
    getText: () => message,
    getSelection: () => {
      const el = messageRef.current;
      if (!el) return null;
      return el.selectionEnd > el.selectionStart ? { start: el.selectionStart, end: el.selectionEnd } : null;
    },
    getEditor: () => messageRef.current,
    replaceRange: ({ start, end }, text) =>
      setMessage((current) => current.slice(0, start) + text + current.slice(end)),
    replaceAll: (text) => setMessage(text),
    append: (text) => setMessage((current) => `${current}${current.trim() ? "\n\n" : ""}${text}`),
    keepAsNew: (text) => {
      addNote({ title: `${title.trim() || "Reminder"} (AI)`, body: text, tags: ["ai"] });
      toast.success("Saved as a new note");
    },
    keepAsNewLabel: "Keep as a new note",
    field: "message",
    setTitle,
    getTitle: () => title,
    suggestions: [
      "What should this reminder actually say?",
      "Make this impossible to ignore.",
    ],
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={reminder ? "Edit reminder" : "New reminder"}>
      <div className="space-y-3">
        <Field label="Title">
          <input
            className={inputCls}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            autoFocus
            onKeyDown={(e) => e.key === "Enter" && save()}
          />
          {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
        </Field>
        <Field label="Message">
          <div className="mb-2 flex justify-end">
            <AIWritingMenu adapter={writingAdapter} />
          </div>
          <textarea
            ref={messageRef}
            className={inputCls}
            rows={2}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="When">
            <input
              type="datetime-local"
              className={inputCls}
              value={when}
              onChange={(e) => setWhen(e.target.value)}
            />
          </Field>
          <Field label="Repeat">
            <Select
              value={repeat}
              onChange={setRepeat}
              options={REPEATS.map((r) => ({ value: r.value, label: r.label }))}
            />
          </Field>
        </div>
        <ParentPicker value={parent} onChange={setParent} />
        <div className="flex justify-end gap-2 pt-1">
          <button className={btnGhost} onClick={() => onOpenChange(false)}>
            Close
          </button>
          <button className={btnPrimary} onClick={save}>
            {reminder ? "Save changes" : "Add reminder"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------- Note dialog ---------- */

const NOTE_PREFS_KEY = "waymark.note.prefs";
const NOTE_TEXT_MIN = 12;
const NOTE_TEXT_MAX = 22;

type NotePrefs = { size: number; mono: boolean };

/** Writing preferences live per machine, not in the workspace data. */
function readNotePrefs(): NotePrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(NOTE_PREFS_KEY) ?? "{}") as Partial<NotePrefs>;
    return {
      size:
        typeof raw.size === "number" && raw.size >= NOTE_TEXT_MIN && raw.size <= NOTE_TEXT_MAX ? raw.size : 15,
      mono: Boolean(raw.mono),
    };
  } catch {
    return { size: 15, mono: false };
  }
}

export function NoteDialog({
  open,
  onOpenChange,
  note,
  defaultParent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  note?: Note | null;
  defaultParent?: ParentRef | null;
}) {
  const addNote = useStore((s) => s.addNote);
  const updateNote = useStore((s) => s.updateNote);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [parent, setParent] = useState<ParentRef | null>(null);
  const [error, setError] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  const [prefs, setPrefs] = useState<NotePrefs>(() => readNotePrefs());

  useEffect(() => {
    if (!open) return;
    setTitle(note?.title ?? "");
    setBody(note?.body ?? "");
    setTags(note?.tags ?? []);
    setParent(note?.parent ?? defaultParent ?? null);
    setError("");
  }, [open, note, defaultParent]);

  useEffect(() => {
    try {
      localStorage.setItem(NOTE_PREFS_KEY, JSON.stringify(prefs));
    } catch {}
  }, [prefs]);

  const save = () => {
    if (!title.trim() && !body.trim()) {
      setError("Write something first.");
      return;
    }
    const payload = { title: title.trim() || "Untitled note", body, tags, parent };
    if (note) updateNote(note.id, payload);
    else addNote(payload);
    onOpenChange(false);
  };

  const writingAdapter: WritingAdapter = {
    kind: "note",
    surface: "note",
    title: title.trim() || "Untitled note",
    ...(note ? { itemId: note.id } : {}),
    tags,
    ...(parent ? { parent } : {}),
    getText: () => body,
    getSelection: () => {
      const el = bodyRef.current;
      if (!el) return null;
      return el.selectionEnd > el.selectionStart
        ? { start: el.selectionStart, end: el.selectionEnd }
        : null;
    },
    getEditor: () => bodyRef.current,
    replaceRange: ({ start, end }, text) =>
      setBody((current) => current.slice(0, start) + text + current.slice(end)),
    replaceAll: (text) => setBody(text),
    append: (text) => setBody((current) => `${current}${current.trim() ? "\n\n" : ""}${text}`),
    keepAsNew: (text) => {
      addNote({ title: `${title.trim() || "Untitled note"} (AI)`, body: text, tags: [...tags, "ai"] });
      toast.success("Saved as a new note");
    },
    keepAsNewLabel: "Keep as a new note",
    field: "body",
    setTitle,
    getTitle: () => title,
    suggestions: [
      "What is the strongest idea in here?",
      "What am I leaving unsaid?",
      "Give me three ways to open this.",
    ],
  };

  const words = body.trim() ? body.trim().split(/\s+/).length : 0;
  const saveOnKey = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      save();
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={note ? "Edit note" : "New note"}
      wide
      expandable
      resizable
      fill
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <input
          className="w-full shrink-0 border-0 bg-transparent px-0 font-display text-xl font-semibold text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={saveOnKey}
          placeholder="Untitled note"
          aria-label="Note title"
          autoFocus
        />
        {error && <p className="shrink-0 text-xs text-destructive">{error}</p>}

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-background">
          <div className="flex shrink-0 items-center gap-1 border-b border-border bg-muted/30 px-2 py-1">
            <span className="mr-1 hidden text-[11px] font-medium text-muted-foreground sm:inline">Text size</span>
            <button
              type="button"
              className="flex h-6 w-6 items-center justify-center rounded text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
              onClick={() => setPrefs((p) => ({ ...p, size: Math.max(NOTE_TEXT_MIN, p.size - 1) }))}
              disabled={prefs.size <= NOTE_TEXT_MIN}
              title="Smaller text"
              aria-label="Smaller text"
            >
              A−
            </button>
            <span className="tabular w-5 text-center font-mono text-[11px] text-muted-foreground">{prefs.size}</span>
            <button
              type="button"
              className="flex h-6 w-6 items-center justify-center rounded text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
              onClick={() => setPrefs((p) => ({ ...p, size: Math.min(NOTE_TEXT_MAX, p.size + 1) }))}
              disabled={prefs.size >= NOTE_TEXT_MAX}
              title="Larger text"
              aria-label="Larger text"
            >
              A+
            </button>
            <span className="mx-1 h-4 w-px bg-border" />
            <button
              type="button"
              onClick={() => setPrefs((p) => ({ ...p, mono: !p.mono }))}
              aria-pressed={prefs.mono}
              title="Toggle a monospace writing font"
              className={cn(
                "rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors",
                prefs.mono
                  ? "bg-accent text-accent-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              Mono
            </button>
            <span className="mx-1 h-4 w-px bg-border" />
            <AIWritingMenu adapter={writingAdapter} />
            <span className="ml-auto truncate text-[11px] text-muted-foreground">
              {words} {words === 1 ? "word" : "words"} · {body.length} {body.length === 1 ? "character" : "characters"}
            </span>
          </div>
          <textarea
            ref={bodyRef}
            className="min-h-0 w-full flex-1 resize-none bg-transparent px-4 py-3 text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
            style={{
              fontSize: `${prefs.size}px`,
              lineHeight: 1.7,
              fontFamily: prefs.mono
                ? "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
                : "inherit",
            }}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={saveOnKey}
            placeholder="Write freely — plain text, one thought per line works well."
            aria-label="Note body"
          />
        </div>

        <div className="grid shrink-0 grid-cols-2 gap-3">
          <Field label="Tags">
            <TagInput tags={tags} onChange={setTags} />
          </Field>
          <ParentPicker value={parent} onChange={setParent} />
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-muted-foreground">Ctrl+Enter saves · Esc closes</span>
          <div className="flex items-center gap-2">
            <button className={btnGhost} onClick={() => onOpenChange(false)}>
              Close
            </button>
            <button className={btnPrimary} onClick={save}>
              {note ? "Save changes" : "Add note"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ---------- Document dialog ---------- */

function formatFileSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function DocDialog({
  open,
  onOpenChange,
  doc,
  defaultParent,
  defaultKind = "doc",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc?: Doc | null;
  defaultParent?: ParentRef | null;
  defaultKind?: "doc" | "table";
}) {
  const addDoc = useStore((s) => s.addDoc);
  const updateDoc = useStore((s) => s.updateDoc);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [parent, setParent] = useState<ParentRef | null>(null);
  const [attachment, setAttachment] = useState<PickedFile | null>(null);
  const [clearAttachments, setClearAttachments] = useState(false);
  const [pickingFile, setPickingFile] = useState(false);
  const [error, setError] = useState("");
  const [fileError, setFileError] = useState("");
  const [kind, setKind] = useState<"doc" | "table">(defaultKind);
  const [table, setTable] = useState<Table>(() => emptyTable("", 4, 3));
  const [activeCell, setActiveCell] = useState<{ r: number; c: number } | null>(null);
  const docBodyRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const hasTable = Boolean(doc?.tables?.length);
    setKind(hasTable ? "table" : doc ? "doc" : defaultKind);
    setTable(doc?.tables?.[0] ?? emptyTable(doc?.title ?? "", 4, 3));
    setTitle(doc?.title ?? "");
    setBody(doc?.body ?? "");
    setTags(doc?.tags ?? []);
    setParent(doc?.parent ?? defaultParent ?? null);
    setAttachment(null);
    setClearAttachments(false);
    setPickingFile(false);
    setActiveCell(null);
    setError("");
    setFileError("");
  }, [open, doc, defaultParent, defaultKind]);

  const save = () => {
    if (kind === "table") {
      const hasContent = title.trim() || table.rows.some((r) => r.some((c) => c.trim()));
      if (!hasContent) {
        setError("Give the table a name or add some data first.");
        return;
      }
      const payload: Partial<Doc> & { title: string } = {
        title: title.trim() || "Untitled table",
        body: "",
        tags,
        parent,
        attachments: [],
        sheets: [],
        tables: [{ ...table, name: title.trim() || table.name }],
      };
      if (doc) updateDoc(doc.id, payload);
      else addDoc(payload);
      onOpenChange(false);
      return;
    }
    const hasAttachment = Boolean(attachment || (doc?.attachments?.length && !clearAttachments));
    if (!title.trim() && !body.trim() && !hasAttachment) {
      setError("Write something or attach a file first.");
      return;
    }
    const payload: Partial<Doc> & { title: string } = {
      title: title.trim() || "Untitled document",
      body,
      tags,
      parent,
      attachments: attachment
        ? [
            {
              id: `att-${Date.now()}`,
              originalName: attachment.name,
              storedName: attachment.name,
              path: attachment.path,
              mime: attachment.mime,
              size: attachment.size,
              format: attachment.format,
              createdAt: new Date().toISOString(),
            },
          ]
        : clearAttachments
          ? []
          : doc?.attachments ?? [],
      sheets: [],
      tables: [],
    };
    if (doc) updateDoc(doc.id, payload);
    else addDoc(payload);
    onOpenChange(false);
  };

  const docWritingAdapter: WritingAdapter = {
    kind: "doc",
    surface: "doc",
    title: title.trim() || "Untitled document",
    ...(doc ? { itemId: doc.id } : {}),
    tags,
    ...(parent ? { parent } : {}),
    getText: () => body,
    getSelection: () => {
      const el = docBodyRef.current;
      if (!el) return null;
      return el.selectionEnd > el.selectionStart
        ? { start: el.selectionStart, end: el.selectionEnd }
        : null;
    },
    getEditor: () => docBodyRef.current,
    replaceRange: ({ start, end }, text) =>
      setBody((current) => current.slice(0, start) + text + current.slice(end)),
    replaceAll: (text) => setBody(text),
    append: (text) => setBody((current) => `${current}${current.trim() ? "\n\n" : ""}${text}`),
    keepAsNew: (text) => {
      addDoc({
        title: `${title.trim() || "Untitled document"} (AI)`,
        body: text,
        tags: [...tags, "ai"],
        parent,
        attachments: [],
        sheets: [],
        tables: [],
      });
      toast.success("Saved as a new document");
    },
    keepAsNewLabel: "Keep as a new document",
    field: "body",
    setTitle,
    getTitle: () => title,
    suggestions: [
      "What is this document arguing?",
      "What would make this clearer in one pass?",
      "What is missing for a reader who knows nothing?",
    ],
    createTable: (proposal) => {
      setTitle((current) => current.trim() || proposal.name);
      setTable(mergeTableProposal(emptyTable(proposal.name, proposal.headers.length, 0), proposal, "replace"));
      setKind("table");
    },
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={doc ? (kind === "table" ? "Edit table" : "Edit document") : kind === "table" ? "New table" : "New document"}
      wide
      expandable
      resizable
      fill={kind === "table"}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="inline-flex shrink-0 self-start rounded-lg border border-border p-0.5">
          {(["doc", "table"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={cn(
                "rounded-md px-3 py-1 text-sm transition-colors",
                kind === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {k === "doc" ? "Document" : "Table"}
            </button>
          ))}
        </div>
        <div className="shrink-0">
          <Field label="Title">
            <input
              className={inputCls}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoFocus
              placeholder={kind === "table" ? "e.g. Q3 Budget" : "Untitled document"}
            />
            {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
          </Field>
        </div>
        {kind === "table" ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="mb-1 flex shrink-0 items-center justify-between gap-2">
              <span className={cn(labelCls, "shrink-0")}>Grid</span>
              <AITableMenu
                table={table}
                onChange={setTable}
                title={title}
                activeCell={activeCell}
              />
            </div>
            <TableEditor value={table} onChange={setTable} onSelectCell={setActiveCell} fill />
          </div>
        ) : (
          <>
            <Field label="Body">
              <div className="mb-2 flex justify-end">
                <AIWritingMenu adapter={docWritingAdapter} />
              </div>
              <textarea
                ref={docBodyRef}
                className={inputCls}
                rows={8}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write notes, paste text, or describe this document…"
              />
            </Field>
            <Field label="Local file (optional)">
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/20 p-2">
                <button
                  type="button"
                  className={btnGhost}
                  disabled={!bridge()?.pickFile || pickingFile}
                  onClick={async () => {
                    const b = bridge();
                    if (!b?.pickFile) return;
                    setPickingFile(true);
                    setFileError("");
                    try {
                      const picked = await b.pickFile([
                        { name: "Documents", extensions: ["docx", "xlsx", "pdf", "txt", "md"] },
                      ]);
                      if (picked) {
                        setAttachment(picked);
                        setClearAttachments(false);
                      }
                    } catch {
                      setFileError("Could not select that file. Please try again.");
                    } finally {
                      setPickingFile(false);
                    }
                  }}
                >
                  {pickingFile ? "Choosing…" : "Choose file"}
                </button>
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                  {attachment
                    ? `${attachment.name} · ${formatFileSize(attachment.size)}`
                    : doc?.attachments?.length && !clearAttachments
                      ? doc.attachments.map((item) => item.originalName).join(", ")
                      : "Attach a Word, Excel, PDF, text, or Markdown file"}
                </span>
                {attachment && (
                  <button type="button" className="text-xs text-muted-foreground hover:text-destructive" onClick={() => setAttachment(null)}>
                    Clear selection
                  </button>
                )}
                {doc?.attachments?.length && !clearAttachments && !attachment ? (
                  <button type="button" className="text-xs text-muted-foreground hover:text-destructive" onClick={() => setClearAttachments(true)}>
                    Remove
                  </button>
                ) : null}
                {clearAttachments && (
                  <button type="button" className="text-xs text-primary hover:underline" onClick={() => setClearAttachments(false)}>
                    Undo remove
                  </button>
                )}
              </div>
              {fileError && <p className="mt-1 text-xs text-destructive">{fileError}</p>}
            </Field>
          </>
        )}
        <div className="grid shrink-0 grid-cols-2 gap-3">
          <Field label="Tags">
            <TagInput tags={tags} onChange={setTags} />
          </Field>
          <ParentPicker value={parent} onChange={setParent} />
        </div>
        <div className="flex shrink-0 justify-end gap-2 pt-1">
          <button type="button" className={btnGhost} onClick={() => onOpenChange(false)}>
            Close
          </button>
          <button type="button" className={btnPrimary} onClick={save}>
            {doc ? "Save changes" : kind === "table" ? "Add table" : "Add document"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
