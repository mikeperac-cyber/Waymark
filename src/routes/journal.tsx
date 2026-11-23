import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Calendar,
  Smile,
  Activity,
  Edit,
  Save,
  Archive,
  X,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useStore } from "@/lib/store";
import type { JournalEntry, JournalMood } from "@/lib/types";
import {
  PageHeader,
  Panel,
  btnPrimary,
  btnSecondary,
  btnGhost,
  btnIcon,
  inputCls,
  AutoTextarea,
} from "@/components/common";
import { cn } from "@/lib/utils";
import { today, addDays, compareDates, formatDate } from "@/lib/dates";
import { toast } from "sonner";

const MOODS: { value: JournalMood; label: string; icon: string }[] = [
  { value: "great", label: "Great", icon: "😄" },
  { value: "good", label: "Good", icon: "🙂" },
  { value: "okay", label: "Okay", icon: "😐" },
  { value: "rough", label: "Rough", icon: "😞" },
  { value: "bad", label: "Bad", icon: "😔" },
];

export function JournalPage() {
  const navigate = useNavigate();
  const data = useStore((s) => s.data);
  const journalEntryForDate = useStore((s) => s.journalEntryForDate);
  const saveJournalEntry = useStore((s) => s.saveJournalEntry);
  const defaultMood = useStore(
    (s) => s.data.settings.premium.defaultJournalMood,
  );

  const [date, setDate] = useState(today());
  const entry = journalEntryForDate(date);
  const [draft, setDraft] = useState({
    title: entry?.title ?? "",
    body: entry?.body ?? "",
    mood: entry?.mood ?? defaultMood,
    tags: entry?.tags ?? [],
  });

  // Reset draft when the date changes
  useEffect(() => {
    const current = journalEntryForDate(date);
    setDraft({
      title: current?.title ?? "",
      body: current?.body ?? "",
      mood: current?.mood ?? defaultMood,
      tags: current?.tags ?? [],
    });
  }, [date, defaultMood, journalEntryForDate]);

  const prevDate = addDays(date, -1);
  const nextDate = addDays(date, 1);
  const isToday = compareDates(date, today()) === 0;
  const hasEntry = Boolean(entry);

  const save = useCallback(() => {
    saveJournalEntry({
      date,
      title: draft.title.trim(),
      body: draft.body.trim(),
      mood: draft.mood,
      tags: draft.tags,
    });
    toast.success("Journal entry saved");
  }, [date, draft, saveJournalEntry]);

  const moodBtn = (m: JournalMood) => {
    const active = draft.mood === m;
    return (
      <button
        type="button"
        onClick={() => setDraft({ ...draft, mood: m })}
        aria-pressed={active}
        aria-label={MOODS.find((x) => x.value === m)!.label}
        className={cn(
          "flex flex-col items-center gap-1 px-3 py-2 rounded-lg border transition-colors",
          active
            ? "border-bg-muted bg-muted text-foreground"
            : "border-border text-muted-foreground hover:bg-muted hover:border-border",
        )}
      >
        <span className="text-lg">{MOODS.find((x) => x.value === m)!.icon}</span>
        <span className="text-xs font-medium">{MOODS.find((x) => x.value === m)!.label}</span>
      </button>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Daily Journal"
        description={
          formatDate(date) +
          (hasEntry ? ` · ${draft.mood} mood` : "")
        }
        actions={
          <div className="flex items-center gap-2">
            <button
              className={btnGhost}
              onClick={() => setDate(prevDate)}
              disabled={compareDates(prevDate, today()) > 0}
              aria-label="Previous day"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              className={cn(btnSecondary, isToday && "bg-success text-success-foreground")}
              onClick={() => setDate(today())}
            >
              <Calendar className="h-4 w-4" /> Today
            </button>
            <button
              className={btnGhost}
              onClick={() => setDate(nextDate)}
              disabled={compareDates(nextDate, today()) > 0}
              aria-label="Next day"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        {/* Editor */}
        <Panel
          title="Today's entry"
          hue="write"
          icon={<Edit className="h-4 w-4" />}
          className="flex flex-col min-h-0"
        >
          <div className="mb-4">
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Title
            </label>
            <input
              className={inputCls}
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              placeholder="What's on your mind today…"
            />
          </div>

          <div className="mb-4 flex items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">Mood</span>
            <div className="flex gap-2 flex-wrap">{MOODS.map((m) => moodBtn(m.value))}</div>
          </div>

          <div className="mb-4 flex items-end gap-2">
            <label className="mb-0 text-xs font-medium text-muted-foreground shrink-0">
              Tags
            </label>
            <input
              className={cn(inputCls, "flex-1")}
              value={draft.tags.join(", ")}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  tags: e.target.value
                    .split(",")
                    .map((t) => t.trim().toLowerCase())
                    .filter(Boolean),
                })
              }
              placeholder="work, health, ideas"
            />
          </div>

          <AutoTextarea
            value={draft.body}
            onChange={(v) => setDraft({ ...draft, body: v })}
            placeholder="Write about your day — what went well, what didn't, what you're grateful for…"
            minRows={18}
            className="flex-1 min-h-[400px]"
          />

          <div className="mt-4 flex justify-between items-center">
            <span className="text-xs text-muted-foreground">
              {draft.body.length} characters
            </span>
            <button
              className={cn(btnPrimary, "px-4 py-2")}
              onClick={save}
              disabled={!draft.title.trim() && !draft.body.trim()}
            >
              <Save className="h-4 w-4" /> Save entry
            </button>
          </div>
        </Panel>

        {/* Sidebar: history + mood trend */}
        <div className="flex flex-col gap-4">
          <Panel
            title="Mood"
            hue="capture"
            icon={<Smile className="h-4 w-4" />}
            className="h-[120px] flex flex-col"
          >
            <div className="flex-1 flex items-center justify-center gap-2">
              <span className="text-2xl">
                {MOODS.find((x) => x.value === draft.mood)!.icon}
              </span>
              <span className="text-sm font-medium">{draft.mood}</span>
            </div>
          </Panel>

          <Panel
            title="Recent entries"
            hue="capture"
            icon={<Activity className="h-4 w-4" />}
            className="flex-1 min-h-0 overflow-hidden"
          >
            <div className="min-h-0 flex-1 overflow-y-auto space-y-2">
              {data.journalEntries
                .slice()
                .sort((a, b) => b.date.localeCompare(a.date))
                .slice(0, 10)
                .map((e) => (
                  <button
                    key={e.id}
                    onClick={() => {
                      setDate(e.date);
                      setDraft({
                        title: e.title,
                        body: e.body,
                        mood: e.mood,
                        tags: e.tags,
                      });
                    }}
                    className={cn(
                      "row text-left",
                      e.date === date && "bg-muted border-border",
                    )}
                  >
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full">
                      {MOODS.find((x) => x.value === e.mood)!.icon}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {e.title || "Untitled"}
                    </span>
                    <span className="shrink-0 text-[10px] text-muted-foreground tabular">
                      {formatDate(e.date)}
                    </span>
                  </button>
                ))}
            </div>
            {data.journalEntries.length === 0 && (
              <p className="text-xs text-muted-foreground text-center py-4">
                No entries yet. Write your first one above.
              </p>
            )}
          </Panel>

          <Panel
            title="Quick actions"
            hue="system"
            icon={<Archive className="h-4 w-4" />}
            className="h-[120px] flex flex-col"
          >
            <div className="flex-1 flex items-center justify-center gap-2">
              <button
                className={btnGhost}
                onClick={() => {
                  setDraft({ title: "", body: "", mood: defaultMood, tags: [] });
                  toast.info("Draft cleared");
                }}
              >
                <X className="h-3.5 w-3.5" /> Clear draft
              </button>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

JournalPage.pageHead = () => ({
  title: "Daily Journal",
  description: "One entry per day — capture mood, thoughts and tags.",
});
