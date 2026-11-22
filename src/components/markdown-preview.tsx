import { useState } from "react";
import { Eye, Pencil } from "lucide-react";
import { renderMarkdown } from "@/lib/markdown";
import { cn } from "@/lib/utils";

export function MarkdownPreview({ body, className }: { body: string; className?: string }) {
  const html = renderMarkdown(body);
  return (
    <div
      className={cn("prose-sm max-w-none text-sm", className)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/** Toggleable edit/preview pane for a markdown body. */
export function MarkdownEditor({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1 self-end text-xs">
        <button
          type="button"
          onClick={() => setMode("edit")}
          className={cn(
            "flex items-center gap-1 rounded px-2 py-1 transition-colors",
            mode === "edit" ? "bg-signal-soft text-signal font-medium" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Pencil className="h-3 w-3" /> Edit
        </button>
        <button
          type="button"
          onClick={() => setMode("preview")}
          className={cn(
            "flex items-center gap-1 rounded px-2 py-1 transition-colors",
            mode === "preview" ? "bg-signal-soft text-signal font-medium" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Eye className="h-3 w-3" /> Preview
        </button>
      </div>
      {mode === "edit" ? (
        <textarea
          className="min-h-[200px] w-full resize-y rounded-xl border border-border bg-card p-3 font-mono text-sm outline-none focus:border-primary focus:ring-2 focus:ring-ring"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder ?? "Write in **markdown**…"}
        />
      ) : (
        <div className="min-h-[200px] rounded-xl border border-border bg-card p-3">
          {value.trim() ? (
            <MarkdownPreview body={value} />
          ) : (
            <p className="text-sm text-muted-foreground/50 italic">Nothing to preview yet.</p>
          )}
        </div>
      )}
    </div>
  );
}
