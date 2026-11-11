import { useEffect, useState } from "react";
import { Plus, Zap } from "lucide-react";
import type { Task } from "@/lib/types";
import { PRIORITIES } from "@/lib/types";
import { coerceUrl, guessTitle } from "@/lib/url";
import { useStore } from "@/lib/store";
import { Modal, Field, btnPrimary, btnGhost, inputCls, AutoTextarea, Select, TagInput } from "./common";
import { cn } from "@/lib/utils";

type CaptureKind = "link" | "task" | "note";

/**
 * One-box quick capture: paste a URL to save a link, or type a line and pick
 * task / note. Enter saves with the current kind.
 */
export function QuickCapture({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const addLink = useStore((s) => s.addLink);
  const addTask = useStore((s) => s.addTask);
  const addNote = useStore((s) => s.addNote);
  const [kind, setKind] = useState<CaptureKind>("link");
  const [text, setText] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [dueDate, setDueDate] = useState("");
  const [priority, setPriority] = useState<Task["priority"]>("medium");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setKind("link");
    setText("");
    setTags([]);
    setDueDate("");
    setPriority("medium");
    setError("");
  }, [open]);

  // Auto-switch to link mode when the text looks like a URL
  const handleText = (value: string) => {
    setText(value);
    if (kind !== "link" && coerceUrl(value.trim())) setKind("link");
  };

  const save = () => {
    const value = text.trim();
    if (!value) {
      setError("Type something first.");
      return;
    }
    if (kind === "link") {
      const coerced = coerceUrl(value);
      if (!coerced) {
        setError("That doesn't look like a web address.");
        return;
      }
      addLink({ url: coerced, title: guessTitle(coerced), tags });
    } else if (kind === "task") {
      addTask({ title: value, priority, dueDate: dueDate || null });
    } else {
      addNote({ title: value.split("\n")[0]?.slice(0, 80) || "Untitled note", body: value, tags });
    }
    onOpenChange(false);
  };

  const kindOptions: { value: CaptureKind; label: string }[] = [
    { value: "link", label: "Link" },
    { value: "task", label: "Task" },
    { value: "note", label: "Note" },
  ];

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Quick capture">
      <div className="space-y-3">
        <div className="flex gap-1.5">
          {kindOptions.map((k) => (
            <button
              key={k.value}
              type="button"
              onClick={() => setKind(k.value)}
              className={cn(
                "flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors",
                kind === k.value
                  ? "border-primary bg-signal-soft text-signal"
                  : "border-border text-muted-foreground hover:bg-muted",
              )}
            >
              {kind === k.value && <Plus className="h-3.5 w-3.5" />}
              {k.label}
            </button>
          ))}
        </div>

        <Field label={kind === "link" ? "Address or search" : kind === "task" ? "Task" : "Note"}>
          <AutoTextarea
            value={text}
            onChange={handleText}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                save();
              }
            }}
            minRows={2}
            placeholder={
              kind === "link"
                ? "https://example.com"
                : kind === "task"
                  ? "What needs doing?"
                  : "Write it down…"
            }
          />
          {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
        </Field>

        {kind === "task" && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Due date">
              <input
                type="date"
                className={inputCls}
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </Field>
            <Field label="Priority">
              <Select
                value={priority}
                onChange={setPriority}
                options={PRIORITIES.map((p) => ({ value: p.value, label: p.label }))}
              />
            </Field>
          </div>
        )}

        {kind !== "task" && (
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
            <button className={btnGhost} onClick={() => onOpenChange(false)}>
              Cancel
            </button>
            <button className={btnPrimary} onClick={save}>
              Capture
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
