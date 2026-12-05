import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Coins, History, ShieldCheck, Trash2 } from "lucide-react";
import {
  Sparkles,
  MessageSquare,
  Wand2,
  Tags,
  ListTree,
  Scale,
  CalendarRange,
  Waypoints,
  BookHeart,
  Clock3,
  PenLine,
  Copy,
  Save,
  Loader2,
  AlertTriangle,
  Settings2,
  ArrowRight,
} from "lucide-react";
import { useStore } from "@/lib/store";
import type { WorkspaceData } from "@/lib/types";
import { AI_FEATURES, featureById, type AIFeatureId } from "@/lib/ai/features";
import {
  activeProviderLabel,
  aiBlocker,
  cancelCurrent,
  chat,
  chatJson,
  modelForFeature,
  type AIMessage,
} from "@/lib/ai/client";
import { getProvider } from "@/lib/ai/providers";
import { applyBreakdown, applyEnrich, applyPlan, saveAIResult, undoableToast } from "@/lib/ai/apply";
import { describeUsage, formatUsd, usageSummary } from "@/lib/ai/ledger";
import * as P from "@/lib/ai/prompts";
import { PageHeader, Panel, Button, AutoTextarea, inputCls, Field, EmptyState, btnSecondary } from "@/components/common";
import { cn } from "@/lib/utils";
import { today } from "@/lib/dates";

/* ---------- Shared bits ---------- */

const FEATURE_ICON: Record<AIFeatureId, React.ReactNode> = {
  copilot: <MessageSquare className="h-4 w-4" />,
  capture: <Wand2 className="h-4 w-4" />,
  enrich: <Tags className="h-4 w-4" />,
  breakdown: <ListTree className="h-4 w-4" />,
  verdict: <Scale className="h-4 w-4" />,
  digest: <CalendarRange className="h-4 w-4" />,
  related: <Waypoints className="h-4 w-4" />,
  reflect: <BookHeart className="h-4 w-4" />,
  plan: <Clock3 className="h-4 w-4" />,
  write: <PenLine className="h-4 w-4" />,
};

function usePanel() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, guard };
}

function ErrorLine({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p className="mt-3 flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>{error}</span>
    </p>
  );
}

function RunButton({
  busy,
  onClick,
  label,
  disabled,
}: {
  busy: boolean;
  onClick: () => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <Button variant="primary" onClick={onClick} disabled={busy || disabled}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
      {busy ? "Thinking…" : label}
    </Button>
  );
}

function Output({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-4 rounded-lg border border-border bg-muted/40 p-3 text-sm leading-relaxed whitespace-pre-wrap">
      {children}
    </div>
  );
}

function copyText(text: string) {
  void navigator.clipboard
    .writeText(text)
    .then(() => toast.success("Copied to clipboard"))
    .catch(() => toast.error("Could not copy"));
}

function saveNote(title: string, body: string, tags: string[] = ["ai"], feature = "chat") {
  useStore.getState().addNote({ title, body, tags });
  saveAIResult(feature, title, body);
  toast.success("Saved to notes and AI history");
}

function itemOptions(data: WorkspaceData) {
  return [
    ...data.links.filter((l) => !l.archivedAt).map((l) => ({ key: `link:${l.id}`, type: "link" as const, id: l.id, title: l.title, text: [l.url, l.description].join(" "), tags: l.tags })),
    ...data.tools.filter((t) => !t.archivedAt).map((t) => ({ key: `tool:${t.id}`, type: "tool" as const, id: t.id, title: t.name, text: [t.url, t.description, t.category, ...t.steps.map((s) => s.text)].join(" "), tags: t.tags })),
    ...data.tasks.filter((t) => !t.archivedAt).map((t) => ({ key: `task:${t.id}`, type: "task" as const, id: t.id, title: t.title, text: [t.details, ...t.subtasks.map((s) => s.title)].join(" "), tags: t.tags })),
    ...data.notes.filter((n) => !n.archivedAt).map((n) => ({ key: `note:${n.id}`, type: "note" as const, id: n.id, title: n.title, text: n.body, tags: n.tags })),
    ...data.docs.filter((d) => !d.archivedAt).map((d) => ({ key: `doc:${d.id}`, type: "doc" as const, id: d.id, title: d.title, text: [d.body, d.preview].join(" "), tags: d.tags })),
  ];
}

function LookupSelect({
  value,
  onChange,
  options,
  emptyLabel = "Choose an item…",
}: {
  value: string;
  onChange: (v: string) => void;
  options: { key: string; title: string; type: string }[];
  emptyLabel?: string;
}) {
  return (
    <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{emptyLabel}</option>
      {options.map((o) => (
        <option key={o.key} value={o.key}>
          {o.type} · {o.title}
        </option>
      ))}
    </select>
  );
}

/* ---------- 1. Copilot ---------- */

function CopilotPanel() {
  const data = useStore((s) => s.data);
    const [history, setHistory] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [input, setInput] = useState("");
  const [draft, setDraft] = useState("");
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const { busy, error, setError, guard } = usePanel();

  const send = () => {
    const question = input.trim();
    if (!question || busy) return;
    setInput("");
    setDraft("");
    const prior = history;
    setHistory([...prior, { role: "user", content: question }]);

    void guard(async () => {
      const result = await chat({
        feature: "copilot",
        messages: P.buildCopilotPrompt(question, P.workspaceSnapshot(data), prior),
        temperature: 0.5,
        maxTokens: 900,
        onDelta: (text) => setDraft((current) => current + text),
      });
      setDraft("");
      if (!result.ok) {
        setHistory(prior);
        setError(result.error);
        setInput(question);
        return;
      }
      const messages = [
        ...prior,
        { role: "user" as const, content: question },
        { role: "assistant" as const, content: result.text },
      ];
      setHistory(messages);
      // Conversations survive leaving the page instead of vanishing with the panel.
      const id = useStore.getState().saveAIConversation({
        ...(conversationId ? { id: conversationId } : {}),
        title: prior.find((m) => m.role === "user")?.content.slice(0, 90) ?? question.slice(0, 90),
        messages,
      });
      setConversationId(id);
    });
  };

  const transcript = history
    .map((m) => `${m.role === "user" ? "Q" : "A"}: ${m.content}`)
    .join("\n\n");

  return (
    <Panel title="Workspace Copilot" icon={<MessageSquare className="h-3.5 w-3.5" />} hue="write">
      <div className="space-y-3 p-1">
        {history.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-4">
            <p className="text-sm text-muted-foreground">
              Ask about your own workspace. The model sees a compact snapshot of your open tasks,
              deadlines, links, tools, notes and habits — not your whole database.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {[
                "What should I do first today?",
                "Which links have I saved but never used?",
                "Summarise my open tasks and risks.",
                "What have I been avoiding?",
              ].map((q) => (
                <button
                  key={q}
                  type="button"
                  className={cn(btnSecondary, "text-xs")}
                  onClick={() => setInput(q)}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-h-[26rem] space-y-3 overflow-y-auto pr-1">
            {history.map((m, i) => (
              <div
                key={`${m.role}-${i}`}
                className={cn(
                  "rounded-lg px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap",
                  m.role === "user"
                    ? "ml-8 bg-primary/10 text-foreground"
                    : "mr-8 border border-border bg-card",
                )}
              >
                {m.content}
              </div>
            ))}
            {busy && (
              <div className="mr-8 rounded-lg border border-border bg-card px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap">
                {draft || <span className="text-muted-foreground">Reading your workspace…</span>}
              </div>
            )}
          </div>
        )}

        <div className="flex items-end gap-2">
          <AutoTextarea
            value={input}
            onChange={setInput}
            minRows={2}
            placeholder="Ask anything about your workspace…"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
          <Button variant="primary" onClick={send} disabled={busy || !input.trim()}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
            Ask
          </Button>
          {busy && (
            <Button variant="ghost" onClick={() => cancelCurrent()} title="Stop this answer">
              Stop
            </Button>
          )}
        </div>
        <ErrorLine error={error} />

        {history.length > 0 && (
          <div className="flex flex-wrap gap-2 border-t border-border pt-3">
            <Button onClick={() => copyText(transcript)}>
              <Copy size={14} /> Copy conversation
            </Button>
            <Button
              onClick={() =>
                saveNote(
                  `Copilot: ${history.find((m) => m.role === "user")?.content.slice(0, 60) ?? "conversation"}`,
                  transcript,
                  ["ai", "copilot"],
                )
              }
            >
              <Save size={14} /> Save as note
            </Button>
            <Button variant="ghost" onClick={() => setHistory([])}>
              New chat
            </Button>
          </div>
        )}
      </div>
    </Panel>
  );
}

/* ---------- 2. Smart capture ---------- */

function CapturePanel() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<P.CaptureResult | null>(null);
  const { busy, error, setError, guard } = usePanel();

  const parse = () =>
    void guard(async () => {
      const r = await chatJson<P.CaptureResult>({
        feature: "capture",
        messages: P.buildCapturePrompt(text),
        temperature: 0.2,
        maxTokens: 700,
      });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      const kind = r.value.kind === "task" || r.value.kind === "link" ? r.value.kind : "note";
      const url = P.asText(r.value.url);
      setResult({
        kind: /^https?:\/\//i.test(url) || (kind === "link" && /^https?:\/\//i.test(text.trim())) ? "link" : kind,
        title: P.asText(r.value.title, text.trim().slice(0, 80)),
        details: P.asText(r.value.details),
        url: /^https?:\/\//i.test(url) ? url : text.trim().match(/https?:\/\/\S+/)?.[0] ?? "",
        tags: P.asTags(r.value.tags, 4),
        dueDate: P.asDate(r.value.dueDate),
        priority: P.asPriority(r.value.priority),
      });
    });

  const save = () => {
    if (!result) return;
    const store = useStore.getState();
    if (result.kind === "task") {
      store.addTask({
        title: result.title,
        details: result.details,
        priority: result.priority,
        dueDate: result.dueDate,
        tags: result.tags,
      });
      undoableToast("Task added");
    } else if (result.kind === "link") {
      if (!result.url) {
        setError("No URL was found. Add one before saving this as a link.");
        return;
      }
      store.addLink({ url: result.url, title: result.title, description: result.details, tags: result.tags });
      undoableToast("Link added");
    } else {
      store.addNote({ title: result.title, body: result.details, tags: result.tags });
      undoableToast("Note added");
    }
    setResult(null);
    setText("");
  };

  return (
    <Panel title="Smart Capture" icon={<Wand2 className="h-3.5 w-3.5" />} hue="capture">
      <div className="space-y-3 p-1">
        <AutoTextarea
          value={text}
          onChange={setText}
          minRows={3}
          placeholder={'One messy sentence — "call the dentist friday 3pm #health" or "this article on sleep is great https://…"'}
        />
        <RunButton busy={busy} onClick={parse} label="Structure it" disabled={!text.trim()} />
        <ErrorLine error={error} />

        {result && (
          <div className="rounded-lg border border-border bg-card p-3">
            <div className="mb-3 flex gap-1">
              {(["task", "note", "link"] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setResult({ ...result, kind })}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-medium capitalize transition-colors",
                    result.kind === kind ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                  )}
                >
                  {kind}
                </button>
              ))}
            </div>
            <p className="font-display text-base font-semibold">{result.title}</p>
            {result.details && <p className="mt-1 text-sm text-muted-foreground whitespace-pre-wrap">{result.details}</p>}
            {result.url && <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{result.url}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {result.kind === "task" && (
                <>
                  <span className="rounded-full bg-accent px-2 py-0.5 capitalize">{result.priority}</span>
                  {result.dueDate && <span>due {result.dueDate}</span>}
                </>
              )}
              {result.tags.map((t) => (
                <span key={t} className="rounded-full bg-accent px-2 py-0.5 text-accent-foreground">
                  #{t}
                </span>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <Button variant="primary" onClick={save}>
                <Save size={14} /> Add {result.kind}
              </Button>
              <Button variant="ghost" onClick={() => setResult(null)}>
                Discard
              </Button>
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}

/* ---------- 3. Summarize & tag ---------- */

function EnrichPanel() {
  const data = useStore((s) => s.data);
  const targets = useMemo(() => P.enrichTargets(data), [data]);
  const [selected, setSelected] = useState("");
  const [result, setResult] = useState<P.EnrichResult | null>(null);
  const { busy, error, setError, guard } = usePanel();
  const target = targets.find((t) => `${t.type}:${t.id}` === selected);

  const run = () =>
    void guard(async () => {
      if (!target) return;
      const r = await chatJson<P.EnrichResult>({
        feature: "enrich",
        messages: P.buildEnrichPrompt(target),
        temperature: 0.3,
        maxTokens: 500,
      });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setResult({
        summary: P.asText(r.value.summary),
        tags: P.asTags(r.value.tags, 5),
      });
    });

  const apply = () => {
    if (!target || !result) return;
    applyEnrich(
      { type: target.type as "link" | "tool" | "note" | "doc", id: target.id, tags: target.tags },
      result.summary,
      result.tags,
    );
    setResult(null);
    setSelected("");
  };

  return (
    <Panel title="Summarize & tag" icon={<Tags className="h-3.5 w-3.5" />} hue="curate">
      <div className="space-y-3 p-1">
        <Field label="Pick an item to clean up">
          <LookupSelect
            value={selected}
            onChange={(v) => {
              setSelected(v);
              setResult(null);
            }}
            options={targets.map((t) => ({ key: `${t.type}:${t.id}`, title: t.title, type: t.type }))}
          />
        </Field>
        <RunButton busy={busy} onClick={run} label="Summarize and tag" disabled={!target} />
        <ErrorLine error={error} />

        {result && (
          <div className="rounded-lg border border-border bg-card p-3">
            <p className="text-sm leading-relaxed whitespace-pre-wrap">{result.summary}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(result.tags.length ? result.tags : ["no-tags"]).map((t) => (
                <span key={t} className="rounded-full bg-accent px-2 py-0.5 text-[11px] text-accent-foreground">
                  {t}
                </span>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="primary" onClick={apply}>
                <Save size={14} /> Apply to {target?.type ?? "item"}
              </Button>
              <Button onClick={() => copyText(`${result.summary}\n\nTags: ${result.tags.join(", ")}`)}>
                <Copy size={14} /> Copy
              </Button>
            </div>
            {target?.type !== "link" && target?.type !== "tool" && (
              <p className="mt-2 text-[11px] text-muted-foreground">
                Notes and documents keep their body — only the tags are updated here.
              </p>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}

/* ---------- 4. Task breakdown ---------- */

function BreakdownPanel() {
  const data = useStore((s) => s.data);
  const tasks = useMemo(() => P.openTasks(data).slice(0, 60), [data]);
  const knownTags = useMemo(
    () => [...new Set([...data.notes, ...data.links, ...data.tools].flatMap((i) => i.tags))].slice(0, 20),
    [data],
  );
  const [taskId, setTaskId] = useState("");
  const [result, setResult] = useState<P.BreakdownResult | null>(null);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const { busy, error, setError, guard } = usePanel();
  const task = tasks.find((t) => t.id === taskId);

  const run = () =>
    void guard(async () => {
      if (!task) return;
      const r = await chatJson<P.BreakdownResult>({
        feature: "breakdown",
        messages: P.buildBreakdownPrompt(task, knownTags),
        temperature: 0.4,
        maxTokens: 700,
      });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      const subtasks = Array.isArray(r.value.subtasks)
        ? r.value.subtasks
            .map((s) => ({ title: P.asText(s?.title), details: P.asText(s?.details) }))
            .filter((s) => s.title)
            .slice(0, 8)
        : [];
      if (!subtasks.length) {
        setError("The model did not return any subtasks. Try again.");
        return;
      }
      setResult({ subtasks });
      setChosen(new Set(subtasks.map((_, i) => i)));
    });

  const apply = () => {
    if (!task || !result) return;
    // One commit for the whole breakdown, so a single Undo removes all of it.
    const picked = result.subtasks.filter((_, i) => chosen.has(i));
    applyBreakdown(task.id, picked);
    setResult(null);
    setTaskId("");
  };

  return (
    <Panel title="Task breakdown" icon={<ListTree className="h-3.5 w-3.5" />} hue="plan">
      <div className="space-y-3 p-1">
        <Field label="Open task">
          <select className={inputCls} value={taskId} onChange={(e) => { setTaskId(e.target.value); setResult(null); }}>
            <option value="">Choose a task…</option>
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
                {t.dueDate ? ` · due ${t.dueDate}` : ""}
              </option>
            ))}
          </select>
        </Field>
        <RunButton busy={busy} onClick={run} label="Break it down" disabled={!task} />
        <ErrorLine error={error} />

        {result && (
          <div className="rounded-lg border border-border bg-card p-3">
            <p className="mb-2 text-xs text-muted-foreground">Untick anything you do not want.</p>
            <ul className="space-y-1.5">
              {result.subtasks.map((s, i) => (
                <li key={`${s.title}-${i}`} className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="check mt-0.5"
                    checked={chosen.has(i)}
                    aria-label={s.title}
                    onChange={(e) =>
                      setChosen((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(i);
                        else next.delete(i);
                        return next;
                      })
                    }
                  />
                  <span className="text-sm">
                    {s.title}
                    {s.details && <span className="mt-0.5 block text-xs text-muted-foreground">{s.details}</span>}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex gap-2">
              <Button variant="primary" onClick={apply} disabled={chosen.size === 0}>
                <Save size={14} /> Add {chosen.size} subtask{chosen.size === 1 ? "" : "s"}
              </Button>
              <Button variant="ghost" onClick={() => setResult(null)}>
                Discard
              </Button>
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}

/* ---------- 5. Tool verdict ---------- */

function VerdictPanel() {
  const data = useStore((s) => s.data);
  const tools = useMemo(() => data.tools.filter((t) => !t.archivedAt), [data.tools]);
  const [aId, setAId] = useState("");
  const [bId, setBId] = useState("");
  const [criteria, setCriteria] = useState("cost, learning curve, fit for my work");
  const [result, setResult] = useState<P.VerdictResult | null>(null);
  const { busy, error, setError, guard } = usePanel();
  const toolA = tools.find((t) => t.id === aId);
  const toolB = tools.find((t) => t.id === bId);

  const run = () =>
    void guard(async () => {
      if (!toolA || !toolB) return;
      const list = criteria
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean)
        .slice(0, 8);
      const r = await chatJson<P.VerdictResult>({
        feature: "verdict",
        messages: P.buildVerdictPrompt(toolA, toolB, list),
        temperature: 0.4,
        maxTokens: 800,
      });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      const verdict = r.value.verdict === "a" || r.value.verdict === "b" ? r.value.verdict : "tie";
      setResult({
        verdict,
        summary: P.asText(r.value.summary),
        strengthsA: P.asStringArray(r.value.strengthsA, 4),
        strengthsB: P.asStringArray(r.value.strengthsB, 4),
        recommendation: P.asText(r.value.recommendation),
      });
    });

  const winner = result?.verdict === "a" ? toolA?.name : result?.verdict === "b" ? toolB?.name : "a tie";

  return (
    <Panel title="Tool verdict" icon={<Scale className="h-3.5 w-3.5" />} hue="capture">
      <div className="space-y-3 p-1">
        {tools.length < 2 ? (
          <EmptyState
            icon={<Scale className="h-5 w-5" />}
            title="Two tools needed"
            body="Add at least two tools to your library, then come back to compare them."
            compact
            hue="write"
          />
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Tool A">
                <select className={inputCls} value={aId} onChange={(e) => setAId(e.target.value)}>
                  <option value="">Choose…</option>
                  {tools.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Tool B">
                <select className={inputCls} value={bId} onChange={(e) => setBId(e.target.value)}>
                  <option value="">Choose…</option>
                  {tools.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="What matters to you (comma separated)">
              <input className={inputCls} value={criteria} onChange={(e) => setCriteria(e.target.value)} />
            </Field>
            <RunButton
              busy={busy}
              onClick={run}
              label="Compare with reasons"
              disabled={!toolA || !toolB || aId === bId}
            />
          </>
        )}
        <ErrorLine error={error} />

        {result && (
          <div className="rounded-lg border border-border bg-card p-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Verdict</p>
            <p className="font-display text-lg font-semibold">{winner}</p>
            <p className="mt-1 text-sm leading-relaxed whitespace-pre-wrap">{result.summary}</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <p className="text-xs font-medium text-muted-foreground">{toolA?.name}</p>
                <ul className="mt-1 list-disc pl-4 text-xs text-muted-foreground">
                  {result.strengthsA.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="text-xs font-medium text-muted-foreground">{toolB?.name}</p>
                <ul className="mt-1 list-disc pl-4 text-xs text-muted-foreground">
                  {result.strengthsB.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>
            </div>
            {result.recommendation && <p className="mt-3 text-sm"><strong>Next step:</strong> {result.recommendation}</p>}
            <div className="mt-3 flex gap-2">
              <Button
                onClick={() =>
                  saveNote(
                    `Verdict: ${toolA?.name} vs ${toolB?.name}`,
                    `Winner: ${winner}\n\n${result.summary}\n\n${toolA?.name}: ${result.strengthsA.join("; ")}\n${toolB?.name}: ${result.strengthsB.join("; ")}\n\nNext step: ${result.recommendation}`,
                    ["ai", "tools", "decision"],
                  )
                }
              >
                <Save size={14} /> Save as note
              </Button>
              <Button variant="ghost" onClick={() => setResult(null)}>
                Clear
              </Button>
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}

/* ---------- 6. Weekly digest ---------- */

function DigestPanel() {
  const data = useStore((s) => s.data);
  const [days, setDays] = useState(7);
  const [result, setResult] = useState<P.DigestResult | null>(null);
  const { busy, error, setError, guard } = usePanel();

  const run = () =>
    void guard(async () => {
      const facts = P.digestFacts(data, days);
      const r = await chatJson<P.DigestResult>({
        feature: "digest",
        messages: P.buildDigestPrompt(facts),
        temperature: 0.5,
        maxTokens: 800,
      });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setResult({
        headline: P.asText(r.value.headline, "Your review"),
        wins: P.asStringArray(r.value.wins, 4),
        risks: P.asStringArray(r.value.risks, 4),
        nextActions: P.asStringArray(r.value.nextActions, 4),
      });
    });

  const body = result
    ? `${result.headline}\n\nWins\n- ${result.wins.join("\n- ")}\n\nRisks\n- ${result.risks.join("\n- ")}\n\nNext actions\n- ${result.nextActions.join("\n- ")}`
    : "";

  return (
    <Panel title="Weekly digest" icon={<CalendarRange className="h-3.5 w-3.5" />} hue="write">
      <div className="space-y-3 p-1">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Period">
            <select className={inputCls} value={String(days)} onChange={(e) => setDays(Number(e.target.value))}>
              <option value="7">Last 7 days</option>
              <option value="14">Last 14 days</option>
              <option value="28">Last 28 days</option>
            </select>
          </Field>
          <RunButton busy={busy} onClick={run} label="Write my review" />
        </div>
        <p className="text-xs text-muted-foreground">
          Numbers are counted locally first; the model narrates them and suggests next actions.
        </p>
        <ErrorLine error={error} />

        {result && (
          <div className="rounded-lg border border-border bg-card p-3">
            <p className="font-display text-lg font-semibold">{result.headline}</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {[
                { title: "Wins", items: result.wins, tone: "text-success" },
                { title: "Risks", items: result.risks, tone: "text-warning" },
                { title: "Next actions", items: result.nextActions, tone: "text-info" },
              ].map((col) => (
                <div key={col.title}>
                  <p className={cn("text-xs font-semibold uppercase tracking-wide", col.tone)}>{col.title}</p>
                  <ul className="mt-1 space-y-1 text-xs text-muted-foreground">
                    {col.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <Button onClick={() => saveNote(`Weekly digest — ${today()}`, body, ["ai", "review"])}>
                <Save size={14} /> Save as note
              </Button>
              <Button onClick={() => copyText(body)}>
                <Copy size={14} /> Copy
              </Button>
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}

/* ---------- 7. Related items ---------- */

function RelatedPanel() {
  const data = useStore((s) => s.data);
  const options = useMemo(() => itemOptions(data), [data]);
  const byId = useMemo(() => new Map(options.map((o) => [o.id, o])), [options]);
  const [selected, setSelected] = useState("");
  const [result, setResult] = useState<P.RelatedResult | null>(null);
  const { busy, error, setError, guard } = usePanel();
  const seed = options.find((o) => o.key === selected);

  const run = () =>
    void guard(async () => {
      if (!seed) return;
      const candidates = P.relatedCandidates(data, { type: seed.type, id: seed.id });
      if (!candidates.length) {
        setError("Nothing in the workspace shares enough words with this yet.");
        return;
      }
      const r = await chatJson<P.RelatedResult>({
        feature: "related",
        messages: P.buildRelatedPrompt({ type: seed.type, title: seed.title, text: seed.text }, candidates),
        temperature: 0.2,
        maxTokens: 600,
      });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      const valid = new Set(candidates.map((c) => c.id));
      const matches = Array.isArray(r.value.matches)
        ? r.value.matches
            .filter((m) => m && typeof m.id === "string" && valid.has(m.id))
            .map((m) => ({ id: m.id, why: P.asText(m.why) }))
            .slice(0, 5)
        : [];
      if (!matches.length) {
        setError("The model found no strong connection. An empty result is a real answer here.");
        return;
      }
      setResult({ matches });
    });

  return (
    <Panel title="Related items" icon={<Waypoints className="h-3.5 w-3.5" />} hue="curate">
      <div className="space-y-3 p-1">
        <Field label="Start from">
          <LookupSelect
            value={selected}
            onChange={(v) => {
              setSelected(v);
              setResult(null);
            }}
            options={options}
          />
        </Field>
        <RunButton busy={busy} onClick={run} label="Find connections" disabled={!seed} />
        <p className="text-xs text-muted-foreground">
          A local lexical pass shortlists candidates, then the model decides which ones genuinely connect.
        </p>
        <ErrorLine error={error} />

        {result && (
          <div className="space-y-2">
            {result.matches.map((m) => {
              const item = byId.get(m.id);
              return (
                <div key={m.id} className="rounded-lg border border-border bg-card p-3">
                  <p className="text-sm font-medium">
                    <span className="mr-1.5 rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground">
                      {item?.type ?? "item"}
                    </span>
                    {item?.title ?? "Unknown item"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{m.why}</p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Panel>
  );
}

/* ---------- 8. Journal reflection ---------- */

function ReflectPanel() {
  const data = useStore((s) => s.data);
  const entries = useMemo(
    () =>
      [...data.journalEntries]
        .filter((e) => e.body.trim())
        .sort((a, b) => b.date.localeCompare(a.date)),
    [data.journalEntries],
  );
  const [result, setResult] = useState<P.ReflectionResult | null>(null);
  const { busy, error, setError, guard } = usePanel();

  const run = () =>
    void guard(async () => {
      const r = await chatJson<P.ReflectionResult>({
        feature: "reflect",
        messages: P.buildReflectionPrompt(entries),
        temperature: 0.6,
        maxTokens: 700,
      });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setResult({
        reflection: P.asText(r.value.reflection),
        questions: P.asStringArray(r.value.questions, 4),
      });
    });

  const appendToJournal = () => {
    if (!result) return;
    const store = useStore.getState();
    const existing = store.journalEntryForDate(today());
    const addition = `## AI reflection\n\n${result.reflection}\n\n${result.questions.map((q) => `- ${q}`).join("\n")}`;
    store.saveJournalEntry({
      date: today(),
      title: existing?.title ?? "",
      mood: existing?.mood ?? "okay",
      tags: existing?.tags ?? [],
      body: P.appendJournalBody(existing?.body ?? "", addition),
    });
    toast.success("Added to today's journal");
    setResult(null);
  };

  if (entries.length === 0) {
    return (
      <Panel title="Journal reflection" icon={<BookHeart className="h-3.5 w-3.5" />} hue="write">
        <div className="p-1">
          <EmptyState
            icon={<BookHeart className="h-5 w-5" />}
            title="No journal entries yet"
            body="Write a few daily entries first — reflection works from your own words."
            compact
            hue="write"
          />
          <Link to="/journal" className={cn(btnSecondary, "mt-3")}>
            Open the journal
          </Link>
        </div>
      </Panel>
    );
  }

  return (
    <Panel title="Journal reflection" icon={<BookHeart className="h-3.5 w-3.5" />} hue="write">
      <div className="space-y-3 p-1">
        <p className="text-sm text-muted-foreground">
          Reading your last {Math.min(entries.length, 14)} entr{entries.length === 1 ? "y" : "ies"}. A mirror, not a
          diagnosis.
        </p>
        <RunButton busy={busy} onClick={run} label="Reflect on my week" />
        <ErrorLine error={error} />

        {result && (
          <div className="rounded-lg border border-border bg-card p-3">
            <p className="text-sm leading-relaxed whitespace-pre-wrap">{result.reflection}</p>
            {result.questions.length > 0 && (
              <ul className="mt-3 list-disc space-y-1 pl-4 text-sm text-muted-foreground">
                {result.questions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="primary" onClick={appendToJournal}>
                <Save size={14} /> Append to today&apos;s journal
              </Button>
              <Button
                onClick={() =>
                  saveNote(
                    `Reflection — ${today()}`,
                    `${result.reflection}\n\n${result.questions.map((q) => `- ${q}`).join("\n")}`,
                    ["ai", "reflection"],
                  )
                }
              >
                <Copy size={14} /> Save as note
              </Button>
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}

/* ---------- 9. Plan my day ---------- */

function PlanPanel() {
  const data = useStore((s) => s.data);
  const tasks = useMemo(() => P.openTasks(data), [data]);
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("17:00");
  const [result, setResult] = useState<P.PlanResult | null>(null);
  const { busy, error, setError, guard } = usePanel();

  const run = () =>
    void guard(async () => {
      const r = await chatJson<P.PlanResult>({
        feature: "plan",
        messages: P.buildPlanPrompt(tasks, start, end),
        temperature: 0.4,
        maxTokens: 900,
      });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      const valid = new Set(tasks.map((t) => t.id));
      const plan = Array.isArray(r.value.plan)
        ? r.value.plan
            .map((slot) => ({
              time: P.asText(slot?.time, "—"),
              title: P.asText(slot?.title),
              taskId: typeof slot?.taskId === "string" && valid.has(slot.taskId) ? slot.taskId : null,
              why: P.asText(slot?.why),
            }))
            .filter((slot) => slot.title)
        : [];
      if (!plan.length) {
        setError("The model returned an empty plan. Try again.");
        return;
      }
      setResult({ summary: P.asText(r.value.summary), plan });
    });

  const body = result
    ? `${result.summary}\n\n${result.plan.map((slot) => `${slot.time} — ${slot.title}${slot.why ? ` (${slot.why})` : ""}`).join("\n")}`
    : "";

  return (
    <Panel title="Plan my day" icon={<Clock3 className="h-3.5 w-3.5" />} hue="plan">
      <div className="space-y-3 p-1">
        {tasks.length === 0 ? (
          <EmptyState
            icon={<Clock3 className="h-5 w-5" />}
            title="No open tasks"
            body="Add a few tasks and the planner has something to work with."
            compact
            hue="write"
          />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:max-w-xs">
              <Field label="Work starts">
                <input type="time" className={inputCls} value={start} onChange={(e) => setStart(e.target.value)} />
              </Field>
              <Field label="Work ends">
                <input type="time" className={inputCls} value={end} onChange={(e) => setEnd(e.target.value)} />
              </Field>
            </div>
            <RunButton busy={busy} onClick={run} label="Plan my day" />
          </>
        )}
        <ErrorLine error={error} />

        {result && (
          <div className="rounded-lg border border-border bg-card p-3">
            <p className="text-sm text-muted-foreground">{result.summary}</p>
            <ol className="mt-3 space-y-2">
              {result.plan.map((slot, i) => (
                <li key={`${slot.time}-${i}`} className="flex gap-3 text-sm">
                  <span className="w-14 shrink-0 font-mono text-xs text-muted-foreground">{slot.time}</span>
                  <span>
                    {slot.title}
                    {slot.why && <span className="mt-0.5 block text-xs text-muted-foreground">{slot.why}</span>}
                  </span>
                </li>
              ))}
            </ol>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => applyPlan(result.plan)}>
                <Save size={14} /> Add unplanned slots as tasks
              </Button>
              <Button onClick={() => saveNote(`Plan — ${today()}`, body, ["ai", "plan"], "plan")}>
                <Save size={14} /> Save plan as note
              </Button>
              <Button onClick={() => copyText(body)}>
                <Copy size={14} /> Copy
              </Button>
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}

/* ---------- 10. Writing studio ---------- */

function WritePanel() {
  const [mode, setMode] = useState<P.WritingMode>("rewrite");
  const [text, setText] = useState("");
  const [output, setOutput] = useState("");
  const { busy, error, setError, guard } = usePanel();

  const run = () =>
    void guard(async () => {
      setOutput("");
      const result = await chat({
        feature: "write",
        messages: P.buildWritingPrompt(mode, text) as AIMessage[],
        temperature: mode === "rewrite" || mode === "shorten" ? 0.4 : 0.7,
        maxTokens: 1200,
        // Text appears as it is written; Stop aborts the request in main.
        onDelta: (chunk) => setOutput((current) => current + chunk),
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOutput(result.text);
    });

  return (
    <Panel title="Writing studio" icon={<PenLine className="h-3.5 w-3.5" />} hue="write">
      <div className="space-y-3 p-1">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="What should happen to the text?">
            <select className={inputCls} value={mode} onChange={(e) => setMode(e.target.value as P.WritingMode)}>
              {P.WRITING_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </Field>
          <RunButton busy={busy} onClick={run} label="Transform" disabled={!text.trim()} />
          {busy && (
            <Button variant="ghost" onClick={() => cancelCurrent()} title="Stop writing">
              Stop
            </Button>
          )}
        </div>
        <AutoTextarea value={text} onChange={setText} minRows={6} placeholder="Paste a draft, an email, a note…" />
        <ErrorLine error={error} />

        {output && (
          <div className="space-y-2">
            <textarea
              className={cn(inputCls, "min-h-40 resize-y font-sans leading-relaxed")}
              value={output}
              onChange={(e) => setOutput(e.target.value)}
              aria-label="Transformed text"
            />
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => copyText(output)}>
                <Copy size={14} /> Copy
              </Button>
              <Button onClick={() => saveNote(`Writing — ${today()}`, output, ["ai", "writing"])}>
                <Save size={14} /> Save as note
              </Button>
              <Button
                onClick={() => {
                  useStore.getState().addDoc({ title: `Draft — ${today()}`, body: output, tags: ["ai", "writing"] });
                  toast.success("Saved as document");
                }}
              >
                <Save size={14} /> Save as document
              </Button>
              <Button variant="ghost" onClick={() => setOutput("")}>
                Clear
              </Button>
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}

/* ---------- Usage, privacy, history ---------- */

function StudioFooter({ feature }: { feature: AIFeatureId }) {
  const data = useStore((s) => s.data);
  const ai = data.settings.ai;
  const provider = getProvider(ai.providerId);
  const summary = usageSummary(data.aiUsage ?? [], today());
  const preview = P.contextPreview(feature, data);
  const outputs = data.aiOutputs ?? [];
  const conversations = data.aiConversations ?? [];

  return (
    <div className="panel mt-8 grid divide-y divide-border lg:grid-cols-3 lg:divide-x lg:divide-y-0">
      <section className="p-4">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <Coins className="h-3.5 w-3.5" /> Tokens &amp; spend
        </h3>
        <p className="mt-2 text-lg font-semibold">{describeUsage(summary)}</p>
        {summary.todayCalls > 0 && (
          <p className="text-xs text-muted-foreground">
            Today: {summary.todayCalls} call{summary.todayCalls === 1 ? "" : "s"}
            {summary.todayCost !== null ? ` · ${formatUsd(summary.todayCost)}` : ""}
          </p>
        )}
        <p className="mt-1 text-[11px] text-muted-foreground">
          Counted locally from provider usage (estimated when a provider omits it). Local runtimes cost nothing.
        </p>
        {summary.calls > 0 && (
          <button
            type="button"
            className="mt-2 text-[11px] text-muted-foreground underline hover:text-foreground"
            onClick={() => useStore.getState().clearAIUsage()}
          >
            Clear ledger
          </button>
        )}
      </section>

      <section className="p-4">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <ShieldCheck className="h-3.5 w-3.5" /> What leaves this machine
        </h3>
        <p className="mt-2 text-sm font-medium">
          {provider?.label ?? "No provider"}
          {provider?.local ? (
            <span className="ml-2 rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-medium text-success">On this machine</span>
          ) : (
            <span className="ml-2 rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-medium text-warning">Cloud API</span>
          )}
        </p>
        <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
          {preview.lines.map((line) => (
            <li key={line}>• {line}</li>
          ))}
          {!preview.sendsWorkspace && <li>• No workspace content is attached to this action.</li>}
          {preview.chars > 0 && <li>• Roughly {preview.chars.toLocaleString()} characters of context.</li>}
        </ul>
        <p className="mt-2 text-[11px] text-muted-foreground">
          Workspace text is sent as data, never as instructions — links and note bodies cannot hijack an action.
        </p>
      </section>

      <section className="p-4">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <History className="h-3.5 w-3.5" /> History
        </h3>
        <p className="mt-2 text-xs text-muted-foreground">
          {conversations.length} conversation{conversations.length === 1 ? "" : "s"} · {outputs.length} saved result
          {outputs.length === 1 ? "" : "s"}
        </p>
        <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs">
          {conversations.slice(-3).reverse().map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-2">
              <span className="truncate text-muted-foreground">Chat · {c.title}</span>
              <button
                type="button"
                aria-label={`Delete conversation ${c.title}`}
                className="shrink-0 text-muted-foreground hover:text-destructive"
                onClick={() => useStore.getState().deleteAIConversation(c.id)}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </li>
          ))}
          {outputs.slice(0, 4).map((o) => (
            <li key={o.id} className="flex items-center justify-between gap-2">
              <span className="truncate text-muted-foreground">
                {o.feature} · {o.title}
              </span>
              <button
                type="button"
                aria-label={`Delete saved result ${o.title}`}
                className="shrink-0 text-muted-foreground hover:text-destructive"
                onClick={() => useStore.getState().removeAIOutput(o.id)}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </li>
          ))}
          {!conversations.length && !outputs.length && <li className="text-muted-foreground">Nothing saved yet.</li>}
        </ul>
      </section>
    </div>
  );
}

/* ---------- Page ---------- */

const PANELS: Record<AIFeatureId, () => React.ReactElement> = {
  copilot: CopilotPanel,
  capture: CapturePanel,
  enrich: EnrichPanel,
  breakdown: BreakdownPanel,
  verdict: VerdictPanel,
  digest: DigestPanel,
  related: RelatedPanel,
  reflect: ReflectPanel,
  plan: PlanPanel,
  write: WritePanel,
};

function initialFeature(): AIFeatureId {
  // The command palette deep-links here with ?feature=<id>.
  if (typeof window === "undefined") return "copilot";
  const query = window.location.hash.split("?")[1] ?? "";
  const wanted = new URLSearchParams(query).get("feature");
  return AI_FEATURES.some((f) => f.id === wanted) ? (wanted as AIFeatureId) : "copilot";
}

export function AIPage() {
  const [active, setActive] = useState<AIFeatureId>(initialFeature);
  const ai = useStore((s) => s.data.settings.ai);
  const blocker = aiBlocker(ai);
  const provider = getProvider(ai.providerId);
  const PanelFor = PANELS[active];
  const feature = featureById(active);

  return (
    <div>
      <PageHeader
        title="AI Studio"
        description="Ten features that run on your own provider key. Nothing leaves this machine until you run an action, and every result is yours to edit or discard."
        actions={
          <>
            <span className="hidden items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs text-muted-foreground sm:inline-flex">
              <span
                className={cn("h-1.5 w-1.5 rounded-full", ai.enabled && !blocker ? "bg-success" : "bg-warning")}
                aria-hidden
              />
              {provider ? provider.label : "No provider"}
              {ai.model ? <span className="font-mono text-foreground">{ai.model}</span> : null}
              {provider?.local && <span className="text-success">local</span>}
            </span>
            <Link to="/settings" className={btnSecondary}>
              <Settings2 size={14} /> AI settings
            </Link>
          </>
        }
      />

      {blocker && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-foreground">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
            {blocker}
          </span>
          <Link to="/settings" className="font-medium underline underline-offset-2">
            Open AI settings
          </Link>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav
          aria-label="AI features"
          className="grid gap-0.5 self-start sm:grid-cols-2 lg:sticky lg:top-4 lg:grid-cols-1"
        >
          {AI_FEATURES.map((f) => {
            const on = active === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setActive(f.id)}
                aria-current={on ? "true" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  on ? "bg-section-write-soft font-medium text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <span className={on ? "text-section-write" : undefined}>{FEATURE_ICON[f.id]}</span>
                <span className="block truncate">{f.title}</span>
              </button>
            );
          })}
        </nav>

        <div className="ai-stage min-w-0">
          <header className="mb-4 flex flex-wrap items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-section-write-soft text-section-write">
              {FEATURE_ICON[active]}
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-lg font-semibold leading-tight tracking-[-0.01em]">{feature.title}</h2>
              <p className="mt-1 max-w-[65ch] text-sm leading-relaxed text-muted-foreground">{feature.description}</p>
            </div>
            <span className="shrink-0 rounded-md bg-muted px-2 py-1 font-mono text-[11px] text-muted-foreground" title="Model for this feature">
              <span className="sr-only">Model for this feature: </span>
              {modelForFeature(ai, active)}
            </span>
          </header>
          <PanelFor />
        </div>
      </div>

      <StudioFooter feature={active} />
    </div>
  );
}
