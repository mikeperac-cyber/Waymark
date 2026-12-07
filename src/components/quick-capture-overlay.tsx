import { useState, useEffect } from "react";
import { Plus, Zap, Sparkles } from "lucide-react";
import { useStore } from "@/lib/store";
import { Modal, Field, btnPrimary, btnGhost, inputCls, AutoTextarea, Select, TagInput } from "./common";
import type { Priority, TaskRecurrence } from "@/lib/types";
import { PRIORITIES, TASK_RECURRENCES } from "@/lib/types";
import { coerceUrl, guessTitle, splitCaptureLine } from "@/lib/url";
import { parseQuickCapture } from "@/lib/nlp";
import { cn } from "@/lib/utils";

type CaptureKind = "link" | "task" | "note" | "reminder";

export function QuickCaptureOverlay() {
  const open = useStore((s) => s.captureOpen);
  const setOpen = useStore((s) => s.setCaptureOpen);
  const addLink = useStore((s) => s.addLink);
  const addTask = useStore((s) => s.addTask);
  const addNote = useStore((s) => s.addNote);
  const addReminder = useStore((s) => s.addReminder);
  const nlpEnabled = useStore((s) => s.data.settings.nlpQuickCapture);
  const [kind, setKind] = useState<CaptureKind>("link");
  const [text, setText] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [dueDate, setDueDate] = useState("");
  const [priority, setPriority] = useState<Priority>("medium");
  const [repeat, setRepeat] = useState<TaskRecurrence>("none");
  const [error, setError] = useState("");
  const [nlpPreview, setNlpPreview] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setKind("link"); setText(""); setTags([]); setDueDate("");
      setPriority("medium"); setRepeat("none"); setError(""); setNlpPreview(null);
    }
  }, [open]);

  const handleText = (value: string) => {
    setText(value);
    if (!nlpEnabled || !value.trim()) { setNlpPreview(null); return; }
    if (kind !== "link" && coerceUrl(value.trim())) { setKind("link"); return; }
    const hasMarkers = /#|\b(today|tomorrow|next week|mon|tue|wed|thu|fri|sat|sun)\b|!\w|repeat:/i.test(value);
    if (hasMarkers) {
      const parsed = parseQuickCapture(value);
      const parts: string[] = [];
      if (parsed.kind !== "task") parts.push(`type: ${parsed.kind}`);
      if (parsed.dueDate) parts.push(`date: ${parsed.dueDate}`);
      if (parsed.priority) parts.push(`prio: ${parsed.priority}`);
      if (parsed.tags.length) parts.push(parsed.tags.map((t) => `#${t}`).join(" "));
      if (parsed.recurrence && parsed.recurrence !== "none") parts.push(`repeats: ${parsed.recurrence}`);
      setNlpPreview(parts.length ? parts.join(" · ") : null);
    } else {
      setNlpPreview(null);
    }
  };

  const save = () => {
    const value = text.trim();
    if (!value) { setError("Type something first."); return; }

    // NLP path: parse structured capture
    if (nlpEnabled && /#|\b(today|tomorrow|next week)\b|!\w|repeat:/i.test(value)) {
      const parsed = parseQuickCapture(value);
      const url = parsed.url ?? coerceUrl(parsed.title);
      if (parsed.kind === "link" && url) {
        addLink({ url, title: guessTitle(url), tags: parsed.tags });
      } else if (parsed.kind === "note") {
        addNote({ title: parsed.title.slice(0, 80) || "Untitled note", body: parsed.body ?? value, tags: parsed.tags });
      } else if (parsed.kind === "reminder") {
        addReminder({ title: parsed.title.slice(0, 80) || "Reminder", message: value, remindAt: parsed.dueDate ? new Date(parsed.dueDate + "T09:00:00").toISOString() : new Date(Date.now() + 86400000).toISOString(), repeat: parsed.recurrence ?? repeat });
      } else {
        addTask({ title: parsed.title, priority: parsed.priority ?? priority, dueDate: parsed.dueDate ?? (dueDate || null), recurrence: parsed.recurrence ?? repeat, tags: parsed.tags });
      }
      setOpen(false);
      return;
    }

    // Original path
    if (kind === "link") {
      // Accept a pasted line like "Article title https://…" by pulling the URL out.
      const target = splitCaptureLine(value);
      if (!target) { setError("That doesn't look like a web address."); return; }
      addLink({ url: target.url, title: target.title || guessTitle(target.url), tags });
    } else if (kind === "task") {
      addTask({ title: value, priority, dueDate: dueDate || null, recurrence: repeat, tags });
    } else if (kind === "note") {
      addNote({ title: value.split("\n")[0]?.slice(0, 80) || "Untitled note", body: value, tags });
    } else {
      addReminder({ title: value.split("\n")[0]?.slice(0, 80) || "Reminder", message: value, remindAt: new Date(Date.now() + 86400000).toISOString(), repeat });
    }
    setOpen(false);
  };

  const kindOptions: { value: CaptureKind; label: string }[] = [
    { value: "link", label: "Link" },
    { value: "task", label: "Task" },
    { value: "note", label: "Note" },
    { value: "reminder", label: "Reminder" },
  ];

  return (
    <Modal open={open} onOpenChange={setOpen} title="Quick capture">
      <div className="space-y-3">
        <div className="flex gap-1.5">
          {kindOptions.map((k) => (
            <button key={k.value} type="button" onClick={() => setKind(k.value)}
              className={cn("flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors",
                kind === k.value ? "border-primary bg-signal-soft text-signal" : "border-border text-muted-foreground hover:bg-muted")}>
              {kind === k.value && <Plus className="h-3.5 w-3.5" />}
              {k.label}
            </button>
          ))}
        </div>

        <Field label={kind === "link" ? "Address or search" : kind === "task" ? "Task" : kind === "note" ? "Note" : "Reminder title"}>
          <AutoTextarea
            value={text} onChange={handleText}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); } }}
            minRows={2}
            placeholder={nlpEnabled ? "Try: buy milk tomorrow !high #errands" : kind === "link" ? "https://example.com" : kind === "task" ? "What needs doing?" : kind === "note" ? "Write it down…" : "Reminder title…"}
          />
          {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
          {nlpPreview && (
            <p className="mt-1.5 flex items-center gap-1.5 text-xs text-signal">
              <Sparkles className="h-3 w-3 shrink-0" />
              <span className="truncate">NLP: {nlpPreview}</span>
            </p>
          )}
        </Field>

        {kind === "task" && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Due date">
              <input type="date" className={inputCls} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </Field>
            <Field label="Priority">
              <Select value={priority} onChange={setPriority} options={PRIORITIES.map((p) => ({ value: p.value, label: p.label }))} />
            </Field>
          </div>
        )}

        {kind === "reminder" && (
          <Field label="Repeat">
            <Select value={repeat} onChange={setRepeat} options={TASK_RECURRENCES.map((r) => ({ value: r.value, label: r.label }))} />
          </Field>
        )}

        {kind !== "task" && kind !== "reminder" && (
          <Field label="Tags (optional)">
            <TagInput tags={tags} onChange={setTags} />
          </Field>
        )}

        <div className="flex items-center justify-between pt-1">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Zap className="h-3.5 w-3.5 text-signal" />
            Enter to save · Shift+Enter for a new line
          </p>
          <div className="flex gap-2">
            <button className={btnGhost} onClick={() => setOpen(false)}>Cancel</button>
            <button className={btnPrimary} onClick={save}>Capture</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
