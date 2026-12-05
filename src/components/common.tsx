import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from "react";
import { useRouterState, useNavigate } from "@tanstack/react-router";
import * as Dialog from "@radix-ui/react-dialog";
import { X, Plus, Maximize2, Minimize2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { ALL_ROUTES, SECTIONS, sectionForPath } from "@/lib/sections";
import { workspaceCounts } from "@/lib/workspace-counts";
import type { LinkStatus, ToolStatus, Priority, TaskStatus } from "@/lib/types";
import { LINK_STATUSES, TOOL_STATUSES, PRIORITIES, TASK_STATUSES } from "@/lib/types";

/* ---------- Modal ---------- */

export function Modal({
  open,
  onOpenChange,
  title,
  children,
  wide,
  expandable,
  resizable,
  fill,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
  /** Adds a button that stretches the dialog over the whole window. */
  expandable?: boolean;
  /** Lets the reader drag the bottom-right corner to any size. */
  resizable?: boolean;
  /** Stretch the body to the dialog height, for editor-style dialogs. */
  fill?: boolean;
}) {
  const [maximized, setMaximized] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const draggedSize = useRef<{ width: string; height: string }>({ width: "", height: "" });

  // Every opening starts from the default size instead of a leftover full-screen state.
  useEffect(() => {
    if (!open) setMaximized(false);
  }, [open]);

  // Native resizing writes inline width/height, which would beat the full-window
  // classes. Park the dragged size and put it back when the dialog is restored.
  const toggleMaximized = () => {
    const el = contentRef.current;
    if (!maximized) {
      draggedSize.current = { width: el?.style.width ?? "", height: el?.style.height ?? "" };
      if (el) {
        el.style.width = "";
        el.style.height = "";
      }
    } else if (el) {
      el.style.width = draggedSize.current.width;
      el.style.height = draggedSize.current.height;
    }
    setMaximized((v) => !v);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/40 backdrop-blur-[2px] data-[state=open]:animate-pop-in" />
        <Dialog.Content
          ref={contentRef}
          aria-describedby={undefined}
          className={cn(
            "fixed left-1/2 top-1/2 z-50 flex -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-xl border border-border bg-card p-5 shadow-lift focus:outline-none data-[state=open]:animate-pop-in",
            maximized
              ? "h-[calc(100vh-1.5rem)] max-h-none w-[calc(100vw-1.5rem)] max-w-none"
              : cn(
                  "max-h-[84vh]",
                  fill && "h-[min(84vh,50rem)]",
                  // A concrete width (rather than only a max-width) lets the native
                  // resize handle pull the dialog wider than its default column.
                  resizable
                    ? wide
                      ? "w-[min(48rem,calc(100vw-2rem))] max-w-none"
                      : "w-[min(34rem,calc(100vw-2rem))] max-w-none"
                    : cn("w-[calc(100vw-2rem)]", wide ? "max-w-3xl" : "max-w-lg"),
                  resizable && "min-h-80 min-w-80 resize",
                ),
          )}
        >
          <div className="mb-4 flex shrink-0 items-start justify-between gap-3">
            <Dialog.Title className="font-display text-lg font-semibold">{title}</Dialog.Title>
            <div className="flex shrink-0 items-center gap-1">
              {expandable && (
                <button
                  type="button"
                  onClick={toggleMaximized}
                  className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  title={maximized ? "Restore size" : "Fill the window"}
                  aria-label={maximized ? "Restore dialog size" : "Fill the window with this dialog"}
                  aria-pressed={maximized}
                >
                  {maximized ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                </button>
              )}
              <Dialog.Close className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
                <X className="h-4 w-4" />
              </Dialog.Close>
            </div>
          </div>
          <div className={cn("min-h-0", fill && "flex flex-1 flex-col")}>{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  body,
  confirmLabel = "Delete",
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  body: string;
  confirmLabel?: string;
  onConfirm: () => void;
}) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={title}>
      <p className="text-sm text-muted-foreground">{body}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button className={btnGhost} onClick={() => onOpenChange(false)}>
          Cancel
        </button>
        <button
          className={btnDanger}
          onClick={() => {
            onConfirm();
            onOpenChange(false);
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

/* ---------- Buttons & fields ---------- */

export const btnPrimary =
  "inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:brightness-105 active:brightness-95 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
export const btnSecondary =
  "inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
export const btnGhost =
  "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
export const btnDanger =
  "inline-flex items-center gap-1.5 rounded-md bg-destructive px-3 py-1.5 text-sm font-medium text-destructive-foreground transition-colors hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
export const btnIcon =
  "inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function Button({
  variant = "secondary",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "icon";
}) {
  const styles = {
    primary: btnPrimary,
    secondary: btnSecondary,
    ghost: btnGhost,
    danger: btnDanger,
    icon: btnIcon,
  };
  return <button type="button" className={cn(styles[variant], className)} {...props} />;
}

export const inputCls =
  "w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring";
export const labelCls = "mb-1 block text-xs font-medium text-muted-foreground";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className={labelCls}>{label}</span>
      {children}
    </label>
  );
}

/* ---------- Tag input ---------- */

export function TagInput({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const t = draft.trim().toLowerCase();
    if (t && !tags.includes(t)) onChange([...tags, t]);
    setDraft("");
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-input bg-background px-2 py-1.5 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring">
      {tags.map((t) => (
        <span
          key={t}
          className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground"
        >
          {t}
          <button
            type="button"
            onClick={() => onChange(tags.filter((x) => x !== t))}
            className="hover:text-destructive"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add();
          } else if (e.key === "Backspace" && !draft && tags.length) {
            onChange(tags.slice(0, -1));
          }
        }}
        onBlur={add}
        placeholder={tags.length ? "" : "Add tags…"}
        className="min-w-24 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
      />
    </div>
  );
}

/* ---------- Badges ---------- */

const linkStatusTone: Record<LinkStatus, string> = {
  inbox: "bg-info-soft text-info",
  active: "bg-success-soft text-success",
  reference: "bg-warning-soft text-warning",
  done: "bg-muted text-muted-foreground",
};

export function LinkStatusBadge({ status }: { status: LinkStatus }) {
  const meta = LINK_STATUSES.find((s) => s.value === status);
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", linkStatusTone[status])}>
      {meta?.label ?? status}
    </span>
  );
}

const toolStatusTone: Record<ToolStatus, string> = {
  idea: "bg-muted text-status-idea",
  evaluating: "bg-warning-soft text-status-evaluating",
  adopting: "bg-info-soft text-status-adopting",
  active: "bg-success-soft text-status-active",
  paused: "bg-muted text-status-paused",
  retired: "bg-muted text-status-retired",
};

export function ToolStatusBadge({ status }: { status: ToolStatus }) {
  const meta = TOOL_STATUSES.find((s) => s.value === status);
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", toolStatusTone[status])}>
      {meta?.label ?? status}
    </span>
  );
}

const priorityTone: Record<Priority, string> = {
  low: "text-priority-low",
  medium: "text-priority-medium",
  high: "text-priority-high",
  urgent: "text-priority-urgent",
};

export function PriorityBadge({ priority }: { priority: Priority }) {
  const meta = PRIORITIES.find((p) => p.value === priority);
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px] font-semibold", priorityTone[priority])}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {meta?.label ?? priority}
    </span>
  );
}

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  const meta = TASK_STATUSES.find((s) => s.value === status);
  const tone =
    status === "done"
      ? "bg-success-soft text-success"
      : status === "doing"
        ? "bg-info-soft text-info"
        : "bg-muted text-muted-foreground";
  return <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", tone)}>{meta?.label}</span>;
}

export function Tag({ children }: { children: ReactNode }) {
  const tagColors = useStore((s) => s.data.settings.tagColors ?? {});
  const name = typeof children === "string" ? children : "";
  const color = name ? tagColors[name.toLowerCase()] : undefined;
  return (
    <span
      className="rounded-full bg-accent px-2 py-0.5 text-[11px] text-accent-foreground"
      style={color ? { backgroundColor: color, color: "#fff" } : undefined}
    >
      {children}
    </span>
  );
}

/* ---------- Page scaffolding ---------- */

/**
 * The one page title block. Every screen uses it so a reader landing anywhere
 * sees the same three levels: which section this is, the page itself, and one
 * line saying what to do here. Screens only supply a title; the section label
 * and the orientation line come from the section registry.
 */
export function PageHeader({
  title,
  count,
  description,
  actions,
  children,
  plain,
}: {
  title: string;
  count?: number | undefined;
  description?: string | undefined;
  actions?: ReactNode;
  children?: ReactNode;
  /** Skip the section label — for a header nested inside another page. */
  plain?: boolean;
}) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const clean = pathname.replace(/\/+$/, "") || "/";
  // `/search` and the detail routes outside the registry must not be mislabelled
  // with the registry's fallback section.
  const known = ALL_ROUTES.some((r) =>
    r.exact ? clean === r.to : clean === r.to || clean.startsWith(`${r.to}/`),
  );
  const section = !plain && known ? sectionForPath(clean) : null;
  const data = useStore((s) => s.data);
  const counts = workspaceCounts(data);
  const summary = description ?? section?.purpose;

  return (
    <div className="mb-6">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          {section && (
            <p className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ background: section.hue }}
                aria-hidden="true"
              />
              <select
                aria-label="Jump to section"
                className="bg-transparent text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground outline-none"
                value={section.id}
                onChange={(e) => {
                  const next = e.target.value;
                  if (next === section.id) return;
                  void navigate({ to: "/section/$sectionId", params: { sectionId: next } });
                }}
              >
                {SECTIONS.map((s) => {
                  const total = s.routes.reduce((a, r) => a + (counts[r.to] ?? 0), 0);
                  return (
                    <option key={s.id} value={s.id}>
                      {s.label}{total > 0 ? ` (${total})` : ""}
                    </option>
                  );
                })}
              </select>
            </p>
          )}
          <div className="flex items-baseline gap-2.5">
            <h1 className="font-display text-[1.75rem] font-bold leading-[1.1] tracking-[-0.02em]">
              {title}
            </h1>
            {typeof count === "number" && (
              <span className="tabular rounded-full bg-muted px-2 py-0.5 font-mono text-xs font-medium text-muted-foreground">
                {count}
              </span>
            )}
          </div>
          {summary && (
            <p className="mt-1.5 max-w-[68ch] text-sm leading-relaxed text-muted-foreground">
              {summary}
            </p>
          )}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

/** Filter / control row that sits directly under a PageHeader. */
export function Toolbar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-5 flex flex-wrap items-center gap-2 border-b border-border pb-3", className)}>
      {children}
    </div>
  );
}

/** Static hue→class map. Tailwind scans source text, so these must be literal. */
const HUE_CHIP: Record<string, string> = {
  capture: "bg-section-capture-soft text-section-capture",
  plan: "bg-section-plan-soft text-section-plan",
  write: "bg-section-write-soft text-section-write",
  curate: "bg-section-curate-soft text-section-curate",
  system: "bg-section-system-soft text-section-system",
};

/** A titled content container. One border, declared once. */
export function Panel({
  title,
  icon,
  hue,
  action,
  children,
  className,
  bodyClassName,
}: {
  title: string;
  icon?: ReactNode;
  hue?: "capture" | "plan" | "write" | "curate" | "system";
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("panel flex flex-col overflow-hidden", className)}>
      <div className="panel-head">
        {icon && (
          <span
            className={cn(
              "flex h-6 w-6 items-center justify-center rounded-md",
              hue ? HUE_CHIP[hue] : "bg-signal-soft text-signal",
            )}
          >
            {icon}
          </span>
        )}
        <h2 className="font-display text-sm font-semibold tracking-[-0.01em]">{title}</h2>
        {action && <div className="ml-auto flex items-center gap-1">{action}</div>}
      </div>
      <div className={cn("min-h-0 flex-1 p-2", bodyClassName)}>{children}</div>
    </section>
  );
}

/** Shared checkbox that matches the app's single checkbox voice. */
export function Checkbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <input
      type="checkbox"
      className="check"
      checked={checked}
      aria-label={label}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

export function EmptyState({
  icon,
  title,
  body,
  actionLabel,
  onAction,
  compact,
  hue,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  actionLabel?: string | undefined;
  onAction?: (() => void) | undefined;
  compact?: boolean;
  hue?: "capture" | "plan" | "write" | "curate" | "system";
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-border text-center",
        compact ? "px-4 py-8" : "px-6 py-16",
      )}
    >
      <div
        className={cn(
          "mb-3 flex h-11 w-11 items-center justify-center rounded-xl",
          hue ? HUE_CHIP[hue] : "bg-signal-soft text-signal",
        )}
      >
        {icon}
      </div>
      <h3 className="font-display text-base font-semibold tracking-[-0.01em]">{title}</h3>
      {body && <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">{body}</p>}
      {actionLabel && onAction && (
        <button
          className={cn(btnPrimary, "mt-4")}
          style={hue ? { background: `var(--section-${hue})`, color: "var(--primary-foreground)" } : undefined}
          onClick={onAction}
        >
          <Plus className="h-4 w-4" />
          {actionLabel}
        </button>
      )}
    </div>
  );
}

/* ---------- Search input with debounce ---------- */

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center py-12 text-sm text-muted-foreground" role="status" aria-live="polite">
      {label}
    </div>
  );
}

export function ErrorState({
  title = "Something went wrong",
  body,
  onRetry,
}: {
  title?: string;
  body?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-destructive/30 bg-destructive/5 px-6 py-12 text-center">
      <h3 className="font-display text-base font-semibold text-destructive">{title}</h3>
      {body && <p className="max-w-sm text-sm text-muted-foreground">{body}</p>}
      {onRetry && (
        <button type="button" className={btnSecondary} onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function FieldError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return <p className="mt-1 text-xs text-destructive">{children}</p>;
}

export function SaveStatus({ status }: { status: "idle" | "saving" | "saved" | "error" }) {
  const label =
    status === "saving" ? "Saving…" : status === "saved" ? "Saved" : status === "error" ? "Save failed" : "";
  if (!label) return null;
  return (
    <span
      className={cn(
        "text-xs",
        status === "error" ? "text-destructive" : "text-muted-foreground",
      )}
      role="status"
      aria-live="polite"
    >
      {label}
    </span>
  );
}

export function undoToast(message: string, onUndo: () => void) {
  toast(message, { action: { label: "Undo", onClick: onUndo } });
}

export function useDebounced<T>(value: T, ms = 150): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/* ---------- Select ---------- */

export function Select<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  className?: string;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as T)} className={cn(inputCls, className)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/* ---------- Textarea that auto-grows ---------- */

export function AutoTextarea({
  value,
  onChange,
  placeholder,
  className,
  minRows = 3,
  onKeyDown,
  textareaRef,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  minRows?: number;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  /** Expose the element so editor AI can read the selection and focus it. */
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={(node) => {
        ref.current = node;
        if (textareaRef) textareaRef.current = node;
      }}
      rows={minRows}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      placeholder={placeholder}
      className={cn(inputCls, "resize-none overflow-hidden", className)}
    />
  );
}
