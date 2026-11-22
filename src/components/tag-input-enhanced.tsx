import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { X, Plus } from "lucide-react";
import { useStore, collectTags } from "@/lib/store";
import { cn } from "@/lib/utils";

interface TagInputProps {
  tags: string[];
  onChange: (tags: string[]) => void;
  placeholder?: string;
}

/**
 * Tag input with autocomplete suggestions sourced from all tags in use.
 * Shows usage counts and keyboard navigation.
 */
export function TagInputAutocomplete({ tags, onChange, placeholder = "Add a tag…" }: TagInputProps) {
  const data = useStore((s) => s.data);
  const [input, setInput] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const allTags = useMemo(() => collectTags(data), [data]);
  const suggestions = useMemo(() => {
    if (!input.trim()) return [];
    const lower = input.toLowerCase();
    return allTags
      .filter((t) => t.name.toLowerCase().includes(lower) && !tags.includes(t.name))
      .sort((a, b) => b.total - a.total)
      .slice(0, 8);
  }, [input, allTags, tags]);

  const add = (tag: string) => {
    const clean = tag.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
    if (!clean || tags.includes(clean)) return;
    onChange([...tags, clean]);
    setInput("");
    setHighlighted(0);
    inputRef.current?.focus();
  };

  const remove = (tag: string) => onChange(tags.filter((t) => t !== tag));

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlighted((h) => Math.min(h + 1, suggestions.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlighted((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (suggestions.length > 0 && highlighted >= 0) {
        add(suggestions[highlighted]!.name);
      } else if (input.trim()) {
        add(input);
      }
    } else if (e.key === "Backspace" && !input && tags.length > 0) {
      remove(tags[tags.length - 1]!);
    } else if (e.key === "Escape") {
      setInput("");
      setHighlighted(0);
    }
  };

  return (
    <div className="relative">
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card px-2 py-1.5 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring">
        {tags.map((t) => (
          <span key={t} className="flex items-center gap-1 rounded-md bg-signal-soft px-1.5 py-0.5 text-xs font-medium text-signal">
            #{t}
            <button type="button" onClick={() => remove(t)} className="hover:text-destructive" aria-label={`Remove ${t}`}>
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          className="min-w-[80px] flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/50"
          value={input}
          onChange={(e) => { setInput(e.target.value); setHighlighted(0); }}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 150)}
          placeholder={tags.length === 0 ? placeholder : ""}
          aria-label="Add tag"
        />
      </div>

      {focused && suggestions.length > 0 && (
        <ul className="absolute z-20 mt-1 w-full rounded-lg border border-border bg-card py-1 shadow-lift">
          {suggestions.map((s, i) => (
            <li key={s.name}>
              <button
                type="button"
                className={cn(
                  "flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm",
                  i === highlighted ? "bg-signal-soft text-signal" : "hover:bg-muted",
                )}
                onMouseDown={(e) => { e.preventDefault(); add(s.name); }}
                onMouseEnter={() => setHighlighted(i)}
              >
                <Plus className="h-3 w-3 text-muted-foreground" />
                <span className="flex-1">#{s.name}</span>
                <span className="text-xs text-muted-foreground">{s.total}× used</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
