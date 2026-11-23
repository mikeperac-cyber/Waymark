import { useMemo } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Bookmark, FileText, Link2, ListChecks, StickyNote, Wrench } from "lucide-react";
import { useStore } from "@/lib/store";
import { findRelatedItems } from "@/lib/relationships";
import type { ItemType } from "@/lib/types";
import { cn } from "@/lib/utils";

const ICONS: Record<ItemType, React.ReactNode> = {
  link: <Link2 className="h-3 w-3" />,
  tool: <Wrench className="h-3 w-3" />,
  task: <ListChecks className="h-3 w-3" />,
  note: <StickyNote className="h-3 w-3" />,
  reminder: <Bookmark className="h-3 w-3" />,
  doc: <FileText className="h-3 w-3" />,
};

/** Compact related-item list shared by notes and other detail surfaces. */
export function RelatedItems({
  type,
  id,
  tags,
  className,
}: {
  type: ItemType;
  id: string;
  tags: string[];
  className?: string;
}) {
  const data = useStore((s) => s.data);
  const navigate = useNavigate();
  const related = useMemo(() => findRelatedItems(data, { type, id, tags }), [data, type, id, tags]);
  if (!related.length) return null;

  return (
    <div className={cn("mt-2 border-t border-border pt-2", className)}>
      <p className="text-[11px] font-medium text-muted-foreground">Related</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {related.map((item) => (
          <button
            key={`${item.type}-${item.id}`}
            type="button"
            className="inline-flex max-w-full items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
            title={`${item.type}: ${item.title} · shared tags: ${item.sharedTags.join(", ")}`}
            onClick={() => {
              if (item.type === "tool") void navigate({ to: "/tools/$toolId", params: { toolId: item.id } });
              else if (item.type === "link") void navigate({ to: "/links" });
              else if (item.type === "task") void navigate({ to: "/tasks" });
              else if (item.type === "note") void navigate({ to: "/notes" });
              else if (item.type === "reminder") void navigate({ to: "/reminders" });
              else void navigate({ to: "/docs" });
            }}
          >
            {ICONS[item.type]}
            <span className="truncate">{item.title}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
