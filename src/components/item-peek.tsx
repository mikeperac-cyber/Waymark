import { useEffect, useMemo, useRef, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useNavigate } from "@tanstack/react-router";
import {
  Archive,
  ArrowUpRight,
  Bell,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  Link2,
  ListChecks,
  StickyNote,
  Wrench,
  X,
} from "lucide-react";
import { useStore } from "@/lib/store";
import { peekLane } from "@/lib/peek";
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
  const openerRef = useRef<HTMLElement | null>(null);

  const model = useMemo(() => (peek ? buildModel(data, peek.type, peek.id) : null), [data, peek]);
  const lane = useMemo(
    () => (peek ? peekLane(data, peek.type, peek.id) : { entries: [], index: -1 }),
    [data, peek],
  );
  const drawerOpen = peek !== null && model !== null && style !== "modal";

  // Radix traps focus and closes on Escape, but it leaves the app root
  // readable to assistive tech, so isolate it for the length of the drawer.
  useEffect(() => {
    if (!drawerOpen) return;
    const appRoot = document.getElementById("root");
    appRoot?.setAttribute("inert", "");
    return () => appRoot?.removeAttribute("inert");
  }, [drawerOpen]);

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

  const step = (delta: -1 | 1) => {
    const next = lane.entries[lane.index + delta];
    if (next) useStore.getState().openPeek(next.type, next.id);
  };

  const laneNav = lane.entries.length > 1 && lane.index >= 0 && (
    <div className="flex items-center gap-1">
      <button
        type="button"
        className={btnIcon}
        title="Previous item (←)"
        aria-label="Previous item"
        disabled={lane.index <= 0}
        onClick={() => step(-1)}
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
        {lane.index + 1}/{lane.entries.length}
      </span>
      <button
        type="button"
        className={btnIcon}
        title="Next item (→)"
        aria-label="Next item"
        disabled={lane.index >= lane.entries.length - 1}
        onClick={() => step(1)}
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );

  if (style === "modal") {
    return (
      <Modal open onOpenChange={(open) => !open && closePeek()} title={model.title}>
        {laneNav && <div className="mb-3 flex justify-end">{laneNav}</div>}
        <PeekBody model={model} onOpen={openPage} onArchive={archive} />
      </Modal>
    );
  }

  // Same primitive as the modal style. Radix owns focus trapping, Escape and
  // outside dismissal; the two handlers below cover what it needs a trigger for.
  return (
    <Dialog.Root open onOpenChange={(isOpen) => !isOpen && closePeek()}>
      <Dialog.Portal>
        <Dialog.Close
          aria-label="Dismiss quick look"
          className="fixed inset-0 z-[70] bg-ink/35 backdrop-blur-[1px]"
        />
        <Dialog.Content
          aria-describedby={undefined}
          className="peek-panel fixed right-0 top-0 z-[70] flex h-full w-[min(440px,94vw)] flex-col border-l border-border bg-card shadow-lift focus:outline-none"
          // Nothing in the drawer is editable, so arrow keys walk the lane.
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") step(-1);
            else if (event.key === "ArrowRight") step(1);
          }}
          // Capture the eye before Radix moves focus, and hand it back on close
          // (Radix would restore to a Dialog.Trigger, which the eye buttons are not).
          onOpenAutoFocus={() => {
            openerRef.current = document.activeElement as HTMLElement | null;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const opener = openerRef.current;
            if (opener?.isConnected) opener.focus();
          }}
        >
          <Dialog.Title className="sr-only">{model.title}</Dialog.Title>
          <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-3">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-signal-soft text-signal">
              {KIND_ICON[model.kind]}
            </span>
            <span className="font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
              {KIND_LABEL[model.kind]}
            </span>
            <div className="ml-auto">{laneNav}</div>
            <Dialog.Close
              className={cn(btnIcon, "ml-auto")}
              title="Close quick look"
              aria-label="Close quick look"
            >
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <PeekBody model={model} onOpen={openPage} onArchive={archive} />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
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
