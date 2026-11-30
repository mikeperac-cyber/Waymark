import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ChevronDown,
  History,
  Loader2,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Table2,
} from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { bridge } from "@/lib/platform";
import { emptyTable } from "@/lib/tables";
import type { ParentRef } from "@/lib/types";
import type { TableProposal } from "@/lib/ai/table-merge";
import {
  DETAILS_ACTION,
  TEXT_EDIT_ACTIONS,
  TITLE_ACTION,
  clampEditorText,
  textEditRisk,
  textTier,
  type EditorKind,
  type EditorSurface,
  type TextEditMode,
} from "@/lib/ai/editor-actions";
import { runTableEdit, runTextEdit, previewTextPrompt } from "@/lib/ai/editor";
import {
  buildEditorContext,
  mapRangeThroughEdit,
  maskSecrets,
  redactText,
  redactWithCounts,
  voiceBrief,
  voiceSample,
} from "@/lib/ai/editor-context";
import { cancelCurrent } from "@/lib/ai/client";
import { registerActiveEditor } from "@/lib/ai/active-editor";
import {
  MENU_MAX_HEIGHT,
  MENU_WIDTH,
  placeMenu,
  type MenuPlacement,
} from "@/lib/ai/menu-position";
import { tasksFromText } from "@/lib/ai/batch";
import { AIBrainstorm } from "./ai-brainstorm";
import { TextProposalDialog } from "./ai-proposals";
import { aiTriggerCls } from "./ai-trigger";
import { cn } from "@/lib/utils";

export { aiTriggerCls };

/** Which field of the record the adapter is editing, for durable undo. */
export type WritingField = "body" | "details" | "description" | "message";

/** Everything the menu needs from the editor that owns the draft text. */
export interface WritingAdapter {
  kind: EditorKind;
  surface: EditorSurface;
  title: string;
  /** Existing record id, so accepted edits can be undone later. */
  itemId?: string | null;
  tags?: string[];
  parent?: ParentRef | null;
  getText: () => string;
  getSelection: () => { start: number; end: number } | null;
  /** The live textarea or input, for Ctrl+J and the selection readout. */
  getEditor?: () => HTMLTextAreaElement | HTMLInputElement | null;
  replaceRange: (range: { start: number; end: number }, text: string) => void;
  replaceAll: (text: string) => void;
  append: (text: string) => void;
  keepAsNew: (text: string) => void;
  keepAsNewLabel: string;
  /** The field `replaceAll` writes, for history and durable undo. */
  field: WritingField;
  setTitle?: (text: string) => void;
  getTitle?: () => string;
  createTable?: (proposal: TableProposal) => void;
  /** Extra starting questions for the brainstorm thread. */
  suggestions?: string[];
  /** Extra context for the brainstorm thread, e.g. the week's journal entries. */
  brainstormContext?: () => string;
}

type SessionEdit = {
  key: string;
  label: string;
  field: WritingField | "title";
  before: string;
  after: string;
  at: string;
};

type Proposal = {
  label: string;
  before: string;
  after: string;
  selection: { start: number; end: number } | null;
  /** Full draft before the request, for mapping a selection through typing. */
  baseFull: string;
  streaming: boolean;
  warning?: string;
  error?: string;
};

const GROUP_ORDER = ["Rewrite", "Length", "Tone", "Structure"] as const;
const MENU_ID = "waymark-ai-writing-menu";

export function AIWritingMenu({ adapter }: { adapter: WritingAdapter }) {
  const ai = useStore((s) => s.data.settings.ai);
  const updateSettings = useStore((s) => s.updateSettings);
  const logAIEdit = useStore((s) => s.logAIEdit);
  const revertAIEdit = useStore((s) => s.revertAIEdit);
  const available = ai.enabled && Boolean(bridge()?.aiChat);

  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<MenuPlacement>({ left: 0, width: MENU_WIDTH, maxHeight: MENU_MAX_HEIGHT });
  const [busy, setBusy] = useState<TextEditMode | "table" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [brainstorm, setBrainstorm] = useState(false);
  const [selectionLength, setSelectionLength] = useState(0);
  const [showPayload, setShowPayload] = useState(false);
  const [history, setHistory] = useState<SessionEdit[]>([]);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const adapterRef = useRef(adapter);
  const runRef = useRef<(mode: TextEditMode) => void>(() => {});
  const canceledRef = useRef(false);
  adapterRef.current = adapter;

  // Select the stable array, then filter during render: a selector that builds
  // a new array on every read makes zustand's snapshot check loop.
  const allAIEdits = useStore((s) => s.data.aiEdits);
  const durableEdits = adapter.itemId
    ? (allAIEdits ?? []).filter((edit) => edit.itemId === adapter.itemId).slice(0, 3)
    : [];

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      // The panel lives in a portal, so it is outside the trigger's subtree.
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    // Keyboard users land on the first action, not on the trigger again.
    requestAnimationFrame(() => {
      menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    });
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Track the selection for the toolbar chip and the menu's scope line.
  useEffect(() => {
    const el = adapter.getEditor?.() as HTMLTextAreaElement | null | undefined;
    if (!el) return;
    const sync = () => {
      const selection = adapterRef.current.getSelection();
      setSelectionLength(selection ? selection.end - selection.start : 0);
    };
    el.addEventListener("mouseup", sync);
    el.addEventListener("keyup", sync);
    el.addEventListener("select", sync);
    return () => {
      el.removeEventListener("mouseup", sync);
      el.removeEventListener("keyup", sync);
      el.removeEventListener("select", sync);
    };
  }, [adapter]);

  const focusEditor = useCallback(() => {
    adapterRef.current.getEditor?.()?.focus();
  }, []);

  // Publish this editor so the command palette can act on it.
  useEffect(() => {
    return registerActiveEditor({
      label: `${adapter.surface} ${adapter.field}`,
      hasText: () => Boolean(adapterRef.current.getText().trim()),
      selectionLength: () => {
        const selection = adapterRef.current.getSelection();
        return selection ? selection.end - selection.start : 0;
      },
      focus: focusEditor,
      run: (mode) => {
        focusEditor();
        runRef.current(mode);
      },
    });
  }, [adapter.surface, adapter.field, focusEditor]);

  const fail = useCallback((message: string) => {
    setError(message);
    toast.error(message);
  }, []);

  const place = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPosition(placeMenu(rect, window.innerWidth, window.innerHeight));
  }, []);

  // A short window can be resized or scrolled while the menu is open; keep it
  // beside its trigger and inside the visible area instead of stale.
  useEffect(() => {
    if (!open) return;
    const reposition = () => place();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open, place]);

  const toggle = useCallback(() => {
    setOpen((wasOpen) => {
      if (wasOpen) return false;
      setError(null);
      setShowPayload(false);
      place();
      return true;
    });
  }, []);

  // Ctrl+J inside the editor opens the same menu as the button.
  useEffect(() => {
    const el = adapter.getEditor?.() as HTMLTextAreaElement | null | undefined;
    if (!el) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "j") return;
      event.preventDefault();
      toggle();
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, [adapter, toggle]);

  /** Context and voice for this call, redacted when the person asked for it. */
  const promptExtras = useCallback(() => {
    const data = useStore.getState().data;
    const live = adapterRef.current;
    const context = buildEditorContext({
      data,
      surface: live.surface,
      itemId: live.itemId ?? null,
      title: live.title,
      text: live.getText(),
      ...(live.tags ? { tags: live.tags } : {}),
      ...(live.parent ? { parent: live.parent } : {}),
    });
    const voice = voiceBrief(data.settings.ai);
    const redact = Boolean(data.settings.ai.redact);
    return {
      context: redact ? redactText(context) : context,
      voice: redact ? redactText(voice) : voice,
      redact,
    };
  }, []);

  const remember = useCallback(
    (field: WritingField | "title", label: string, before: string, after: string) => {
      const live = adapterRef.current;
      setHistory((current) =>
        [
          { key: `${Date.now()}-${label}`, label, field, before, after, at: new Date().toISOString() },
          ...current,
        ].slice(0, 20),
      );
      if (live.itemId) {
        logAIEdit({
          surface: live.surface,
          itemId: live.itemId,
          field,
          label,
          before,
          after,
        });
      }
      if (field !== "title" && after.trim().length > 40) {
        const currentAi = useStore.getState().data.settings.ai;
        updateSettings({
          ai: {
            ...currentAi,
            voiceSamples: [...(currentAi.voiceSamples ?? []), voiceSample(after)].slice(-3),
          },
        });
      }
    },
    [logAIEdit, updateSettings],
  );

  const applyTitle = useCallback(
    (label: string, text: string) => {
      const live = adapterRef.current;
      if (!live.setTitle) return;
      const before = live.getTitle?.() ?? "";
      live.setTitle(text);
      remember("title", label, before, text);
      toast.success(`${label} applied`, {
        action: { label: "Undo", onClick: () => live.setTitle?.(before) },
      });
    },
    [remember],
  );

  const run = useCallback(
    async (mode: TextEditMode) => {
      setOpen(false);
      setError(null);
      const live = adapterRef.current;
      const full = live.getText();

      if (mode === "title") {
        if (!live.setTitle) return;
        const source = full.trim() || live.title.trim();
        if (!source) {
          fail("Write something first, then ask for a title.");
          return;
        }
        const { text: payload } = clampEditorText(source);
        const extras = promptExtras();
        const masked = extras.redact ? maskSecrets(payload) : null;
        setBusy(mode);
        try {
          const result = await runTextEdit({
            mode,
            text: masked?.text ?? payload,
            title: live.title,
            kind: live.surface,
            ...extras,
          });
          if (!result.ok) {
            fail(result.error);
            return;
          }
          const restored = masked ? masked.restore(result.text) : result.text;
          applyTitle(TITLE_ACTION.label, restored.replace(/^["'“]|["'”]$/g, "").replace(/\.$/, ""));
        } finally {
          setBusy(null);
        }
        return;
      }

      // "Draft the details" is most useful on an empty field.
      const selection = mode === "continue" || mode === "details" ? null : live.getSelection();
      const target = selection ? full.slice(selection.start, selection.end) : full;
      if (!target.trim() && mode !== "details") {
        fail("Write something first, then ask the AI to help.");
        return;
      }
      const { text: payload, truncated } = clampEditorText(target);
      const extras = promptExtras();
      const masked = extras.redact ? maskSecrets(payload) : null;
      const label = mode === "details" ? DETAILS_ACTION.label : TEXT_EDIT_ACTIONS.find((a) => a.id === mode)?.label ?? "AI edit";
          // Inline, non-streaming: a small selection (or an empty details field)
      // that can be applied in place with undo.
      const inline =
        (mode === "details" && !target.trim()) ||
        Boolean(selection && textEditRisk(target.length) === "inline");
      if (inline) {
        setBusy(mode);
        canceledRef.current = false;
        try {
          const result = await runTextEdit({
            mode,
            text: masked?.text ?? payload,
            title: live.title,
            kind: live.surface,
            ...extras,
          });
          if (canceledRef.current) return;
          if (!result.ok) {
            fail(result.error);
            return;
          }
          const answer = masked ? masked.restore(result.text) : result.text;
          const next = mode === "continue" ? `${target.trimEnd()}\n\n${answer}`.trim() : answer;
          const current = live.getText();
          const range = selection ? mapRangeThroughEdit(full, current, selection) : null;
          const stillThere =
            !selection || (range && current.slice(range.start, range.end) === target);
          if (!selection) {
            if (current !== full) {
              fail("The draft changed while the AI was working. Run the action again.");
              return;
            }
            live.replaceAll(next);
            remember(live.field, label, full, next);
            toast.success(`${label} applied${truncated ? " (text was trimmed)" : ""}`, {
              description: result.warning,
              action: { label: "Undo", onClick: () => live.replaceAll(full) },
            });
            return;
          }
          if (range && stillThere) {
            live.replaceRange(range, next);
            remember(live.field, label, target, next);
            toast.success(`${label} applied${truncated ? " (text was trimmed)" : ""}`, {
              description: result.warning,
              action: { label: "Undo", onClick: () => live.replaceRange(range, target) },
            });
            return;
          }
          // The person edited over the selection; show the result instead of
          // guessing where it belongs.
          setProposal({
            label,
            before: target,
            after: next,
            selection,
            baseFull: full,
            streaming: false,
            ...(result.warning ? { warning: result.warning } : {}),
          });
        } finally {
          setBusy(null);
        }
        return;
      }

      // Whole-body or large-selection changes open a preview, streaming when
      // the setting allows it so a slow model is visible rather than a spinner.
      setProposal({
        label,
        before: target,
        after: "",
        selection,
        baseFull: full,
        streaming: Boolean(ai.streaming),
      });
      setBusy(mode);
      canceledRef.current = false;
      const stream = Boolean(ai.streaming);
      try {
        const result = await runTextEdit({
          mode,
          text: masked?.text ?? payload,
          title: live.title,
          kind: live.surface,
          ...extras,
          ...(stream
            ? {
                onDelta: (delta: string) =>
                  setProposal((current) =>
                    current ? { ...current, after: current.after + delta } : current,
                  ),
              }
            : {}),
        });
        if (canceledRef.current) return;
        if (!result.ok) {
          setProposal(null);
          fail(result.error);
          return;
        }
        const answer = masked ? masked.restore(result.text) : result.text;
        const next = mode === "continue" ? `${target.trimEnd()}\n\n${answer}`.trim() : answer;
        setProposal((current) =>
          current
            ? {
                ...current,
                after: next,
                streaming: false,
                ...(result.warning ? { warning: result.warning } : {}),
              }
            : current,
        );
      } catch (caught) {
        if (!canceledRef.current) {
          setProposal(null);
          fail(caught instanceof Error ? caught.message : "The AI request failed.");
        }
      } finally {
        setBusy(null);
      }
    },
    [ai.streaming, applyTitle, fail, promptExtras, remember],
  );

  runRef.current = (mode) => void run(mode);

  const applyProposal = () => {
    if (!proposal) return;
    const live = adapterRef.current;
    const current = live.getText();
    const { selection, before, after, baseFull, label } = proposal;
    if (selection) {
      const range = mapRangeThroughEdit(baseFull, current, selection);
      if (!range || current.slice(range.start, range.end) !== before) {
        fail("The draft changed while the preview was open. Run the action again.");
        setProposal(null);
        return;
      }
      live.replaceRange(range, after);
      remember(live.field, label, before, after);
      toast.success(`${label} applied`, {
        action: { label: "Undo", onClick: () => live.replaceRange(range, before) },
      });
    } else {
      if (current !== baseFull) {
        fail("The draft changed while the preview was open. Run the action again.");
        setProposal(null);
        return;
      }
      live.replaceAll(after);
      remember(live.field, label, before, after);
      toast.success(`${label} applied`, {
        action: { label: "Undo", onClick: () => live.replaceAll(before) },
      });
    }
    setProposal(null);
  };

  const createTable = async () => {
    if (!adapter.createTable) return;
    setOpen(false);
    setError(null);
    const text = adapter.getText();
    if (!text.trim()) {
      fail("Write something first — the sheet is built from this text.");
      return;
    }
    const { text: payload, truncated } = clampEditorText(text);
    setBusy("table");
    try {
      const result = await runTableEdit({
        mode: "build",
        table: emptyTable(adapter.title || "New table", 3, 0),
        description: `Turn this text into a table with one row per item:\n\n${payload}`,
      });
      if (!result.ok) {
        fail(result.error);
        return;
      }
      adapter.createTable(result.proposal);
      toast.success("Table drafted — review it in the Table tab", {
        description: truncated ? "Only the first 12,000 characters were sent." : result.warning,
      });
    } finally {
      setBusy(null);
    }
  };

  const addReplyAsTasks = (text: string) => {
    const titles = tasksFromText(text);
    if (!titles.length) {
      toast.error("No tasks found in that reply.");
      return;
    }
    for (const title of titles) useStore.getState().addTask({ title });
    toast.success(`${titles.length} task${titles.length === 1 ? "" : "s"} added`);
  };

  if (!available) return null;

  const payloadPreview = (() => {
    if (!showPayload) return null;
    const live = adapterRef.current;
    const full = live.getText();
    const selection = live.getSelection();
    const target = (selection ? full.slice(selection.start, selection.end) : full).trim() || live.title.trim();
    const { text } = clampEditorText(target);
    const extras = promptExtras();
    const masked = ai.redact ? maskSecrets(text) : null;
    const redacted = ai.redact ? redactWithCounts(target) : null;
    return {
      text: previewTextPrompt({
        mode: "improve",
        text: masked?.text ?? text,
        title: live.title,
        kind: live.surface,
        ...extras,
      }),
      counts: redacted?.counts ?? null,
    };
  })();

  return (
    <div className="relative" ref={rootRef}>
      <div className="flex items-center gap-1">
        <button
          ref={triggerRef}
          type="button"
          className={aiTriggerCls}
          onClick={toggle}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              toggle();
            }
          }}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={MENU_ID}
          title="AI writing actions for this draft (Ctrl+J)"
        >
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
          AI
          <ChevronDown className="h-3 w-3" />
        </button>
        {selectionLength > 0 && (
          <span
            className="hidden rounded-full border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline"
            title="The AI actions will apply to this selection"
          >
            {selectionLength.toLocaleString()} sel.
          </span>
        )}
      </div>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={MENU_ID}
            role="menu"
            aria-label="AI writing actions"
            style={{
              position: "fixed",
              left: position.left,
              width: position.width,
              maxHeight: position.maxHeight,
              ...(position.top !== undefined ? { top: position.top } : {}),
              ...(position.bottom !== undefined ? { bottom: position.bottom } : {}),
            }}
            className="z-[9999] overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-xl"
            onKeyDown={(event) => {
              if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
              event.preventDefault();
              const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
              if (!items.length) return;
              const index = items.indexOf(document.activeElement as HTMLElement);
              const next =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? items.length - 1
                    : event.key === "ArrowDown"
                      ? (index + 1) % items.length
                      : (index - 1 + items.length) % items.length;
              items[next]?.focus();
            }}
          >
            <p className="flex items-center justify-between gap-2 px-2 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
              <span>
                {(() => {
                  const selection = adapter.getSelection();
                  if (!selection) return `Whole ${adapter.surface}`;
                  return `Selection · ${(selection.end - selection.start).toLocaleString()} characters`;
                })()}
              </span>
              <span className="normal-case tracking-normal text-muted-foreground/70">Ctrl+J</span>
            </p>
            {error && (
              <p className="mx-1 mb-1 flex items-start gap-1.5 rounded border border-destructive/30 bg-destructive/5 px-2 py-1 text-[11px] text-destructive">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                <span>{error}</span>
              </p>
            )}
            {GROUP_ORDER.map((group) => {
              const actions = TEXT_EDIT_ACTIONS.filter((action) => action.group === group);
              if (!actions.length) return null;
              return (
                <div key={group} className="border-t border-border/60 py-0.5 first:border-t-0">
                  {actions.map((action) => (
                    <button
                      key={action.id}
                      type="button"
                      role="menuitem"
                      className="flex w-full items-baseline justify-between gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                      onClick={() => void run(action.id)}
                    >
                      <span>{action.label}</span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">{action.hint}</span>
                    </button>
                  ))}
                </div>
              );
            })}
            <div className="border-t border-border/60 py-0.5">
              {adapter.setTitle && (
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                  onClick={() => void run("title")}
                >
                  <span>{TITLE_ACTION.label}</span>
                  <span className="text-[10px] text-muted-foreground">{TITLE_ACTION.hint}</span>
                </button>
              )}
              {adapter.surface === "task" && (
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                  onClick={() => void run("details")}
                >
                  <span>{DETAILS_ACTION.label}</span>
                  <span className="text-[10px] text-muted-foreground">{DETAILS_ACTION.hint}</span>
                </button>
              )}
            </div>
            <div className="border-t border-border/60 pt-0.5">
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                onClick={() => {
                  setOpen(false);
                  setBrainstorm(true);
                }}
              >
                <MessageSquare className="h-3.5 w-3.5" /> Brainstorm with me
              </button>
              {adapter.createTable && (
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                  onClick={() => void createTable()}
                >
                  <Table2 className="h-3.5 w-3.5" /> Create a table from this
                </button>
              )}
            </div>

            {(history.length > 0 || durableEdits.length > 0) && (
              <div className="border-t border-border/60 pt-1">
                <p className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
                  <History className="h-3 w-3" /> AI edits on this {adapter.surface}
                </p>
                {history.slice(0, 3).map((edit) => (
                  <div key={edit.key} className="flex items-center justify-between gap-2 px-2 py-1 text-[11px]">
                    <span className="min-w-0 truncate">
                      {edit.label} <span className="text-muted-foreground">just now</span>
                    </span>
                    <button
                      type="button"
                      className="shrink-0 text-primary hover:underline"
                      onClick={() => {
                        if (edit.field === "title") {
                          adapter.setTitle?.(edit.before);
                        } else {
                          adapter.replaceAll(edit.before);
                        }
                        setHistory((current) => current.filter((entry) => entry.key !== edit.key));
                        setOpen(false);
                        toast.success("Reverted this session's change");
                      }}
                    >
                      Restore
                    </button>
                  </div>
                ))}
                {durableEdits.map((edit) => (
                  <div key={edit.id} className="flex items-center justify-between gap-2 px-2 py-1 text-[11px]">
                    <span className="min-w-0 truncate">
                      {edit.label} <span className="text-muted-foreground">· saved</span>
                    </span>
                    <button
                      type="button"
                      className="shrink-0 text-primary hover:underline"
                      onClick={() => {
                        const ok = revertAIEdit(edit.id);
                        setOpen(false);
                        if (ok) toast.success("Reverted the saved AI edit");
                        else toast.error("This field changed since the AI edit, so it was left alone.");
                      }}
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="border-t border-border/60 px-2 py-1.5">
              <button
                type="button"
                className="flex w-full items-center gap-1.5 text-left text-[11px] text-muted-foreground hover:text-foreground"
                onClick={() => setShowPayload((value) => !value)}
                aria-expanded={showPayload}
              >
                <ShieldCheck className="h-3 w-3" />
                {showPayload ? "Hide what will be sent" : "What will be sent?"}
              </button>
              {showPayload && payloadPreview && (
                <div className="mt-1.5 space-y-1.5">
                  <label className="flex items-center gap-2 text-[11px]">
                    <input
                      type="checkbox"
                      checked={Boolean(ai.redact)}
                      onChange={(event) =>
                        updateSettings({
                          ai: { ...useStore.getState().data.settings.ai, redact: event.target.checked },
                        })
                      }
                    />
                    Mask links, emails and long numbers before sending
                  </label>
                  {payloadPreview.counts &&
                    (payloadPreview.counts.links || payloadPreview.counts.emails || payloadPreview.counts.numbers) > 0 && (
                      <p className="text-[10px] text-muted-foreground">
                        Masked {payloadPreview.counts.links} link(s), {payloadPreview.counts.emails} email(s),{" "}
                        {payloadPreview.counts.numbers} long number(s).
                      </p>
                    )}
                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded border border-border bg-muted/40 p-2 font-mono text-[10px] leading-snug text-muted-foreground">
                    {payloadPreview.text}
                  </pre>
                </div>
              )}
            </div>
            <p className="border-t border-border/60 px-2 pt-1.5 text-[10px] leading-snug text-muted-foreground">
              Sent: this {adapter.surface}'s text (capped at 12,000 characters), plus its tags and
              workspace context. Small selections apply in place with Undo; everything else previews
              first.{" "}
              {ai.providerId ? `Model tier: ${textTier("improve")} · ${ai.providerId}` : ""}
            </p>
          </div>,
          document.body,
        )}

      <TextProposalDialog
        open={Boolean(proposal)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            if (proposal?.streaming) {
              canceledRef.current = true;
              cancelCurrent();
            }
            setProposal(null);
            setBusy(null);
          }
        }}
        label={proposal?.label ?? "AI edit"}
        before={proposal?.before ?? ""}
        after={proposal?.after ?? ""}
        keepAsNewLabel={adapter.keepAsNewLabel}
        busy={Boolean(proposal?.streaming)}
        warning={proposal?.warning}
        onStop={() => {
          canceledRef.current = true;
          cancelCurrent();
          setProposal(null);
          setBusy(null);
          toast.message("Stopped the AI request.");
        }}
        onApply={applyProposal}
        onKeepAsNew={() => proposal && adapter.keepAsNew(proposal.after)}
      />

      <AIBrainstorm
        open={brainstorm}
        onOpenChange={setBrainstorm}
        kind={adapter.surface}
        title={adapter.title}
        getText={adapter.getText}
        getSelection={() => {
          const selection = adapter.getSelection();
          return selection ? adapter.getText().slice(selection.start, selection.end) : "";
        }}
        {...(adapter.suggestions ? { suggestions: adapter.suggestions } : {})}
        {...(adapter.brainstormContext ? { context: adapter.brainstormContext() } : {})}
        onInsert={(text) => {
          const before = adapter.getText();
          adapter.append(text);
          remember(adapter.field, "Brainstorm insert", before, adapter.getText());
          toast.success("Inserted into the draft", {
            action: { label: "Undo", onClick: () => adapter.replaceAll(before) },
          });
        }}
        onSaveAsNew={(text) => adapter.keepAsNew(text)}
        onAddAsTasks={addReplyAsTasks}
      />
    </div>
  );
}
