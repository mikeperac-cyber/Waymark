import { useEffect, useState } from "react";
import { AlertTriangle, ListPlus, Loader2, Save, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { cancelCurrent } from "@/lib/ai/client";
import { runBatchPlan, runBatchText, type BatchItem, type BatchMode, type BatchTask } from "@/lib/ai/batch";
import { Button, Modal, inputCls } from "@/components/common";
import { cn } from "@/lib/utils";

const MODE_LABEL: Record<BatchMode, string> = {
  combine: "Combine into one",
  summarize: "Summarize the set",
  keep: "What is worth keeping",
  plan: "Plan the next actions",
};

/**
 * One batch dialog for every list screen: the person picks what they mean, sees
 * the answer, and only then decides whether it becomes a note, real tasks, or
 * nothing at all. Archive review never deletes anything.
 */
export function AIBatchDialog({
  open,
  onOpenChange,
  title,
  items,
  modes = ["summarize", "combine"],
  defaultMode = "summarize",
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  items: BatchItem[];
  modes?: BatchMode[];
  defaultMode?: BatchMode;
  onSaved?: () => void;
}) {
  const addNote = useStore((s) => s.addNote);
  const addTask = useStore((s) => s.addTask);
  const [mode, setMode] = useState<BatchMode>(defaultMode);
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [text, setText] = useState("");
  const [tasks, setTasks] = useState<BatchTask[]>([]);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(defaultMode);
    setInstruction("");
    setText("");
    setTasks([]);
    setWarning(null);
    setError(null);
    setBusy(false);
    setStreaming(false);
  }, [open, defaultMode]);

  const run = async () => {
    if (!items.length || busy) return;
    setBusy(true);
    setError(null);
    setWarning(null);
    setText("");
    setTasks([]);
    try {
      if (mode === "plan") {
        const result = await runBatchPlan({
          items,
          ...(instruction.trim() ? { instruction: instruction.trim() } : {}),
        });
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setTasks(result.tasks);
        return;
      }
      setStreaming(true);
      const result = await runBatchText({
        mode,
        items,
        ...(instruction.trim() ? { instruction: instruction.trim() } : {}),
        onDelta: (delta) => setText((current) => current + delta),
      });
      if (!result.ok) {
        setText("");
        setError(result.error);
        return;
      }
      setText(result.text);
      if (result.warning) setWarning(result.warning);
    } finally {
      setStreaming(false);
      setBusy(false);
    }
  };

  const saveNote = () => {
    if (!text.trim()) return;
    addNote({ title: `${title} (AI)`, body: text, tags: ["ai"] });
    toast.success("Saved as a new note");
    onOpenChange(false);
    onSaved?.();
  };

  const saveTasks = () => {
    if (!tasks.length) return;
    for (const task of tasks) {
      addTask({ title: task.title, details: task.details });
    }
    toast.success(`${tasks.length} task${tasks.length === 1 ? "" : "s"} added`);
    onOpenChange(false);
    onSaved?.();
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={title} wide expandable>
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <p className="text-xs text-muted-foreground">
          {items.length} item{items.length === 1 ? "" : "s"} in scope. Only their titles and short
          excerpts are sent. Nothing in the workspace changes until you save the result.
        </p>

        <div className="flex flex-wrap gap-1.5">
          {modes.map((entry) => (
            <button
              key={entry}
              type="button"
              onClick={() => {
                setMode(entry);
                setError(null);
                setText("");
                setTasks([]);
                setWarning(null);
              }}
              className={cn(
                "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                mode === entry
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border hover:bg-muted",
              )}
            >
              {MODE_LABEL[entry]}
            </button>
          ))}
        </div>

        <label className="block">
          <span className="mb-1 block text-[11px] font-medium text-muted-foreground">
            Anything to add? (optional)
          </span>
          <input
            className={inputCls}
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
            placeholder={
              mode === "combine"
                ? "e.g. keep it under one page and end with open questions"
                : mode === "plan"
                  ? "e.g. I have two hours this afternoon"
                  : "e.g. focus on what I finished, not what I planned"
            }
          />
        </label>

        {error && (
          <p className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </p>
        )}
        {warning && (
          <p className="rounded-md border border-warning/40 bg-warning-soft px-2.5 py-1.5 text-[11px] text-warning">
            {warning}
          </p>
        )}

        {(busy || text || tasks.length > 0) && (
          <div className="min-h-40 flex-1 overflow-auto rounded-lg border border-border bg-muted/30 p-3 text-sm leading-relaxed">
            {tasks.length > 0 ? (
              <ol className="space-y-2">
                {tasks.map((task, index) => (
                  <li key={`${task.title}-${index}`} className="rounded-md border border-border bg-card px-2.5 py-2">
                    <span className="font-medium">
                      {index + 1}. {task.title}
                    </span>
                    {task.details && (
                      <span className="mt-0.5 block text-xs text-muted-foreground">{task.details}</span>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="whitespace-pre-wrap" aria-live={streaming ? "polite" : undefined}>
                {text || (busy ? <span className="text-muted-foreground">Working…</span> : null)}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          {streaming && (
            <Button
              variant="ghost"
              onClick={() => {
                cancelCurrent();
                setStreaming(false);
                setBusy(false);
              }}
            >
              Stop
            </Button>
          )}
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          {tasks.length > 0 && (
            <Button variant="primary" onClick={saveTasks}>
              <ListPlus size={14} /> Add {tasks.length} tasks
            </Button>
          )}
          {text.trim() && !tasks.length && (
            <Button variant="primary" onClick={saveNote}>
              <Save size={14} /> Save as a note
            </Button>
          )}
          <Button variant={text || tasks.length ? "secondary" : "primary"} onClick={() => void run()} disabled={busy || !items.length}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
            {busy ? "Working…" : text || tasks.length ? "Run again" : "Generate"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
