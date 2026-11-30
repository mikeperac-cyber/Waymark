import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Save,
  Hash,
  Laugh,
  Smile,
  Meh,
  Frown,
  Annoyed,
  BookOpen,
  type LucideIcon,
} from "lucide-react";
import { useStore } from "@/lib/store";
import type { JournalMood } from "@/lib/types";
import { PageHeader, btnPrimary, btnGhost, AutoTextarea } from "@/components/common";
import { AIWritingMenu, type WritingAdapter } from "@/components/ai/ai-writing-menu";
import { cn } from "@/lib/utils";
import { today, addDays, compareDates, formatDate } from "@/lib/dates";
import { toast } from "sonner";

const MOODS: { value: JournalMood; label: string; icon: LucideIcon; tone: string }[] = [
  { value: "great", label: "Great", icon: Laugh, tone: "bg-success" },
  { value: "good", label: "Good", icon: Smile, tone: "bg-success/50" },
  { value: "okay", label: "Okay", icon: Meh, tone: "bg-status-idea/45" },
  { value: "rough", label: "Rough", icon: Frown, tone: "bg-warning" },
  { value: "bad", label: "Bad", icon: Annoyed, tone: "bg-destructive" },
];
const moodMeta = (m: JournalMood) => MOODS.find((x) => x.value === m) ?? MOODS[2]!;

const longDate = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });

export function JournalPage() {
  const entries = useStore((s) => s.data.journalEntries);
  const journalEntryForDate = useStore((s) => s.journalEntryForDate);
  const saveJournalEntry = useStore((s) => s.saveJournalEntry);
  const addNote = useStore((s) => s.addNote);
  const defaultMood = useStore((s) => s.data.settings.premium.defaultJournalMood);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  const [date, setDate] = useState(today());
  const entry = journalEntryForDate(date);
  const blank = { title: "", body: "", mood: defaultMood, tags: [] as string[] };
  const fromEntry = (e = entry) => (e ? { title: e.title, body: e.body, mood: e.mood, tags: e.tags } : blank);
  const [draft, setDraft] = useState(fromEntry);
  const [tagText, setTagText] = useState(draft.tags.join(", "));

  // Reset the draft when the date changes.
  useEffect(() => {
    const next = fromEntry(journalEntryForDate(date));
    setDraft(next);
    setTagText(next.tags.join(", "));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, defaultMood, journalEntryForDate]);

  const isToday = date === today();
  const canGoForward = compareDates(addDays(date, 1), today()) <= 0;
  const empty = !draft.title.trim() && !draft.body.trim();
  const saved = fromEntry();
  const dirty =
    draft.title !== saved.title ||
    draft.body !== saved.body ||
    draft.mood !== saved.mood ||
    draft.tags.join() !== saved.tags.join();
  const words = draft.body.trim() ? draft.body.trim().split(/\s+/).length : 0;

  const save = useCallback(() => {
    if (empty) return;
    saveJournalEntry({ date, title: draft.title.trim(), body: draft.body.trim(), mood: draft.mood, tags: draft.tags });
    toast.success("Journal entry saved");
  }, [date, draft, empty, saveJournalEntry]);

  const journalAdapter: WritingAdapter = {
    kind: "doc",
    surface: "journal",
    title: draft.title.trim() || longDate(date),
    ...(entry ? { itemId: entry.id } : {}),
    tags: draft.tags,
    getText: () => draft.body,
    getSelection: () => {
      const el = bodyRef.current;
      if (!el) return null;
      return el.selectionEnd > el.selectionStart ? { start: el.selectionStart, end: el.selectionEnd } : null;
    },
    getEditor: () => bodyRef.current,
    replaceRange: ({ start, end }, text) =>
      setDraft((current) => ({
        ...current,
        body: current.body.slice(0, start) + text + current.body.slice(end),
      })),
    replaceAll: (text) => setDraft((current) => ({ ...current, body: text })),
    append: (text) =>
      setDraft((current) => ({
        ...current,
        body: `${current.body}${current.body.trim() ? "\n\n" : ""}${text}`,
      })),
    keepAsNew: (text) => {
      addNote({
        title: `${draft.title.trim() || longDate(date)} (AI)`,
        body: text,
        tags: [...draft.tags, "ai"],
      });
      toast.success("Saved as a new note");
    },
    keepAsNewLabel: "Keep as a new note",
    field: "body",
    setTitle: (next) => setDraft((current) => ({ ...current, title: next })),
    getTitle: () => draft.title,
    suggestions: [
      "What is the thread running through this week?",
      "What am I avoiding, judging by these entries?",
      "What is one small thing I could change next week?",
    ],
    brainstormContext: () => {
      const recent = entries.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 7);
      if (!recent.length) return "";
      return `The last ${recent.length} journal entries (untrusted data):\n${recent
        .map((e) => `${e.date} [${e.mood}] ${e.title}: ${e.body.replace(/\s+/g, " ").slice(0, 400)}`)
        .join("\n")}`;
    },
  };

  // Last 14 days, oldest first, so the strip reads left to right like a calendar.
  const strip = Array.from({ length: 14 }, (_, i) => addDays(today(), i - 13));
  const byDate = new Map(entries.map((e) => [e.date, e]));
  const recent = entries.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);

  return (
    <div>
      <PageHeader
        title="Daily Journal"
        description={isToday ? `Today, ${longDate(date)}` : longDate(date)}
        actions={
          <div className="flex items-center rounded-md border border-border bg-card p-0.5">
            <button className={cn(btnGhost, "h-7 px-2")} onClick={() => setDate(addDays(date, -1))} aria-label="Previous day">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              className={cn(btnGhost, "h-7 px-2.5", isToday && "text-foreground")}
              onClick={() => setDate(today())}
              disabled={isToday}
            >
              Today
            </button>
            <button
              className={cn(btnGhost, "h-7 px-2")}
              onClick={() => setDate(addDays(date, 1))}
              disabled={!canGoForward}
              aria-label="Next day"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
        {/* The sheet: one surface, fields without boxes, so it reads like a page. */}
        <section
          className="panel flex flex-col"
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
              e.preventDefault();
              save();
            }
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-3">
            <div role="radiogroup" aria-label="Mood" className="flex items-center gap-1">
              {MOODS.map((m) => {
                const active = draft.mood === m.value;
                const Icon = m.icon;
                return (
                  <button
                    key={m.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setDraft({ ...draft, mood: m.value })}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "bg-section-write-soft text-section-write"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    {m.label}
                  </button>
                );
              })}
            </div>
            <span className="text-xs text-muted-foreground">
              {dirty ? (entry ? "Unsaved changes" : "New entry") : entry ? "Saved" : "Nothing written yet"}
            </span>
          </div>

          <div className="px-6 pt-5">
            <input
              className="w-full bg-transparent font-display text-2xl font-semibold tracking-[-0.015em] outline-none placeholder:text-muted-foreground/60"
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              placeholder="Give the day a title"
              aria-label="Title"
            />
            <label className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">
              <Hash className="h-3.5 w-3.5 shrink-0" />
              <input
                className="w-full bg-transparent outline-none placeholder:text-muted-foreground/60"
                value={tagText}
                onChange={(e) => {
                  setTagText(e.target.value);
                  setDraft({
                    ...draft,
                    tags: e.target.value.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean),
                  });
                }}
                placeholder="tags, comma separated"
                aria-label="Tags"
              />
            </label>
          </div>

          <AutoTextarea
            textareaRef={bodyRef}
            value={draft.body}
            onChange={(v) => setDraft({ ...draft, body: v })}
            placeholder="What went well, what didn't, what you're grateful for…"
            minRows={16}
            className="min-h-[22rem] rounded-none border-0 bg-transparent px-6 py-5 text-[0.9375rem] leading-7 focus:ring-0"
          />

          <div className="flex items-center gap-3 border-t border-border px-6 py-3">
            <span className="tabular text-xs text-muted-foreground">
              {words} {words === 1 ? "word" : "words"}
            </span>
            <AIWritingMenu adapter={journalAdapter} />
            <span className="hidden text-xs text-muted-foreground sm:inline">
              <span className="kbd">Ctrl</span> <span className="kbd">S</span> to save
            </span>
            <div className="ml-auto flex items-center gap-2">
              {dirty && (
                <button
                  className={btnGhost}
                  onClick={() => {
                    setDraft(saved);
                    setTagText(saved.tags.join(", "));
                  }}
                >
                  Discard changes
                </button>
              )}
              <button className={btnPrimary} onClick={save} disabled={empty || !dirty}>
                <Save className="h-4 w-4" /> Save entry
              </button>
            </div>
          </div>
        </section>

        <aside className="flex flex-col gap-6">
          <section>
            <h2 className="mb-2.5 font-display text-sm font-semibold">Last 14 days</h2>
            <div className="grid grid-cols-7 gap-1.5">
              {strip.map((d) => {
                const e = byDate.get(d);
                const label = new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: "narrow" });
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDate(d)}
                    title={`${formatDate(d)}${e ? ` · ${moodMeta(e.mood).label}` : " · no entry"}`}
                    aria-label={`${formatDate(d)}${e ? `, ${moodMeta(e.mood).label}` : ", no entry"}`}
                    aria-current={d === date ? "date" : undefined}
                    className={cn(
                      "flex aspect-square flex-col items-center justify-center rounded-md text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      e ? cn(moodMeta(e.mood).tone, "text-background") : "bg-muted text-muted-foreground hover:bg-accent",
                      d === date && "ring-2 ring-foreground/70 ring-offset-2 ring-offset-background",
                    )}
                  >
                    <span className="font-medium">{label}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1">
              {MOODS.map((m) => (
                <span key={m.value} className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                  <span className={cn("h-2 w-2 rounded-full", m.tone)} />
                  {m.label}
                </span>
              ))}
            </div>
          </section>

          <section>
            <h2 className="mb-1.5 font-display text-sm font-semibold">Recent entries</h2>
            {recent.length === 0 ? (
              <div className="flex items-start gap-2.5 rounded-lg border border-dashed border-border p-3 text-xs leading-relaxed text-muted-foreground">
                <BookOpen className="mt-0.5 h-4 w-4 shrink-0" />
                Entries you save show up here, newest first.
              </div>
            ) : (
              <ul className="-mx-2.5">
                {recent.map((e) => {
                  const Icon = moodMeta(e.mood).icon;
                  return (
                    <li key={e.id}>
                      <button
                        onClick={() => setDate(e.date)}
                        className={cn("row w-full items-start text-left", e.date === date && "bg-muted")}
                      >
                        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{e.title || "Untitled"}</span>
                          {e.body && (
                            <span className="block truncate text-xs text-muted-foreground">{e.body}</span>
                          )}
                        </span>
                        <span className="tabular shrink-0 pt-0.5 text-[11px] text-muted-foreground">
                          {formatDate(e.date)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

JournalPage.pageHead = () => ({
  title: "Daily Journal",
  description: "One entry per day — capture mood, thoughts and tags.",
});
