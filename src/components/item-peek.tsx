import { useEffect, useMemo, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Archive,
  ArrowUpRight,
  Bell,
  Eye,
  FileText,
  Link2,
  ListChecks,
  StickyNote,
  Wrench,
  X,
} from "lucide-react";
import { useStore } from "@/lib/store";
import { COLLECTION, type ItemType } from "@/lib/types";
import { formatDate, formatDateTime, relativeTime } from "@/lib/dates";
import { displayUrl } from "@/lib/url";
import { cn } from "@/lib/utils";
import { Modal, Tag, btnGhost, btnIcon, btnPrimary, undoToast } from "./common";

/* ---------- Model ---------- */

type PeekModel = {
  kind: ItemType;
  title: string;
  subtitle?: string;
  body?: string;
  tags: string[];
  fields: { label: string; value: string }[];
};

const KIND_LABEL: Record<ItemType, string> = {
  link: "Link",
  tool: "Tool",
  task: "Task",
  note: "Note",
  reminder: "Reminder",
  doc: "Document",
};

const KIND_ICON: Record<ItemType, ReactNode> = {
  link: <Link2 className="h-4 w-4" />,
  tool: <Wrench className="h-4 w-4" />,
  task: <ListChecks className="h-4 w-4" />,
  note: <StickyNote className="h-4 w-4" />,
  reminder: <Bell className="h-4 w-4" />,
  doc: <FileText className="h-4 w-4" />,
};

function buildModel(
  data: ReturnType<typeof useStore.getState>["data"],
  type: ItemType,
  id: string,
): PeekModel | null {
  if (type === "link") {
    const x = data.links.find((v) => v.id === id);
    if (!x) return null;
    return {
      kind: type,
      title: x.title,
      subtitle: displayUrl(x.url),
      body: x.description,
      tags: x.tags,
      fields: [
        { label: "Status", value: x.status },
        { label: "Visits", value: String(x.visits) },
        { label: "Saved", value: relativeTime(x.createdAt) },
      ],
    };
  }
  if (type === "tool") {
    const x = data.tools.find((v) => v.id === id);
    if (!x) return null;
    return {
      kind: type,
      title: x.name,
      subtitle: x.category || displayUrl(x.url),
      body: x.description,
      tags: x.tags,
      fields: [
        { label: "Status", value: x.status },
        { label: "Rating", value: x.rating ? `${x.rating}/5` : "Unrated" },
        { label: "Steps", value: `${x.steps.filter((s) => s.done).length}/${x.steps.length}` },
      ],
    };
  }
  if (type === "task") {
    const x = data.tasks.find((v) => v.id === id);
    if (!x) return null;
    return {
      kind: type,
      title: x.title,
      body: x.details,
      tags: x.tags,
      fields: [
        { label: "Status", value: x.status },
        { label: "Priority", value: x.priority },
        { label: "Due", value: x.dueDate ? formatDate(x.dueDate) : "No date" },
      ],
    };
  }
  if (type === "note") {
    const x = data.notes.find((v) => v.id === id);
    if (!x) return null;
    return {
      kind: type,
      title: x.title,
      body: x.body,
      tags: x.tags,
      fields: [
        { label: "Pinned", value: x.pinned ? "Yes" : "No" },
        { label: "Updated", value: relativeTime(x.updatedAt) },
      ],
    };
  }
  if (type === "reminder") {
    const x = data.reminders.find((v) => v.id === id);
    if (!x) return null;
    return {
      kind: type,
      title: x.title,
      body: x.message,
      tags: [],
      fields: [
        { label: "When", value: formatDateTime(x.remindAt) },
        { label: "Status", value: x.done ? "Done" : "Pending" },
        { label: "Repeat", value: x.repeat },
      ],
    };
  }
  const x = data.docs.find((v) => v.id === id);
  if (!x) return null;
  return {
    kind: type,
    title: x.title,
    body: x.body,
    tags: x.tags,
    fields: [{ label: "Updated", value: relativeTime(x.updatedAt) }],
  };
}

/* ---------- Shared body ---------- */

function PeekBody({
  model,
  onOpen,
  onArchive,
}: {
  model: PeekModel;
  onOpen: () => void;
  onArchive: () => void;
}) {
  return (
    <div className="space-y-4">
      <h2 className="font-display text-xl font-bold leading-snug tracking-[-0.02em]">{model.title}</h2>
      {model.subtitle && (
        <p className="-mt-2 truncate font-mono text-xs text-muted-foreground">{model.subtitle}</p>
      )}
      <dl className="grid grid-cols-2 gap-2">
        {model.fields.map((field) => (
          <div key={field.label} className="rounded-md border border-border bg-background px-2.5 py-1.5">
            <dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {field.label}
            </dt>
            <dd className="mt-0.5 truncate text-sm capitalize">{field.value}</dd>
          </div>
        ))}
      </dl>
      {model.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {model.tags.map((tag) => (
            <Tag key={tag}>{tag}</Tag>
          ))}
        </div>
      )}
      {model.body?.trim() && (
        <p className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">
          {model.body}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="button" className={btnPrimary} onClick={onOpen}>
          <ArrowUpRight className="h-4 w-4" /> Open full page
        </button>
        <button type="button" className={btnGhost} onClick={onArchive}>
          <Archive className="h-4 w-4" /> Archive
        </button>
      </div>
    </div>
  );
}

/* ---------- Peek surface ---------- */

export function ItemPeek() {
  const peek = useStore((s) => s.peek);
  const closePeek = useStore((s) => s.closePeek);
  const style = useStore((s) => s.data.settings.peekStyle) ?? "drawer";
  const data = useStore((s) => s.data);
  const navigate = useNavigate();

  const model = useMemo(() => (peek ? buildModel(data, peek.type, peek.id) : null), [data, peek]);

  // A docked drawer is hand-rolled, so it needs its own Escape handling;
  // the modal gets that from Radix.
  useEffect(() => {
    if (!peek || style === "modal") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePeek();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [peek, style, closePeek]);

  if (!peek || !model) return null;

  const openPage = () => {
    const path =
      model.kind === "tool"
        ? `/tools/${peek.id}`
        : model.kind === "doc"
          ? "/docs"
          : `/${COLLECTION[model.kind]}`;
    closePeek();
    void navigate({ to: path as "/links" });
  };

  const archive = () => {
    useStore.getState().archiveItem(model.kind, peek.id);
    closePeek();
    undoToast(`Archived ${KIND_LABEL[model.kind].toLowerCase()}`, () => useStore.getState().undo());
  };

  if (style === "modal") {
    return (
      <Modal open onOpenChange={(open) => !open && closePeek()} title={model.title}>
        <PeekBody model={model} onOpen={openPage} onArchive={archive} />
      </Modal>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[70]"
      role="dialog"
      aria-modal="true"
      aria-label={`${KIND_LABEL[model.kind]}: ${model.title}`}
    >
      <button
        type="button"
        aria-label="Close quick look"
        className="absolute inset-0 bg-ink/35 backdrop-blur-[1px]"
        onClick={closePeek}
      />
      <aside className="peek-panel absolute right-0 top-0 flex h-full w-[min(440px,94vw)] flex-col border-l border-border bg-card shadow-lift">
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-3">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-signal-soft text-signal">
            {KIND_ICON[model.kind]}
          </span>
          <span className="font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
            {KIND_LABEL[model.kind]}
          </span>
          <button
            type="button"
            className={cn(btnIcon, "ml-auto")}
            onClick={closePeek}
            title="Close"
            aria-label="Close quick look"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <PeekBody model={model} onOpen={openPage} onArchive={archive} />
        </div>
      </aside>
    </div>
  );
}

/* ---------- Trigger ---------- */

export function PeekButton({
  type,
  id,
  className,
}: {
  type: ItemType;
  id: string;
  className?: string;
}) {
  const openPeek = useStore((s) => s.openPeek);
  return (
    <button
      type="button"
      className={cn(btnIcon, className)}
      title="Quick look"
      aria-label="Quick look"
      onClick={() => openPeek(type, id)}
    >
      <Eye className="h-3.5 w-3.5" />
    </button>
  );
}
