import { useState } from "react";
import { Plus, Trash2, Check, Flame, Repeat } from "lucide-react";
import { useStore } from "@/lib/store";
import type { Habit } from "@/lib/types";
import { PageHeader, btnPrimary, btnIcon, inputCls } from "@/components/common";
import { cn } from "@/lib/utils";
import { today, addDays } from "@/lib/dates";

const SUGGESTIONS = ["Read 20 minutes", "Walk outside", "Inbox to zero", "No phone before 9"];

const streakFor = (habit: Habit) => {
  const set = new Set(habit.checks.filter((c) => c.done).map((c) => c.date));
  // An unchecked today does not break a streak that ran through yesterday.
  let d = set.has(today()) ? today() : addDays(today(), -1);
  let streak = 0;
  while (set.has(d)) {
    streak++;
    d = addDays(d, -1);
  }
  return streak;
};

export function HabitsPage() {
  const habits = useStore((s) => s.data.habits).filter((h) => !h.archivedAt);
  const addHabit = useStore((s) => s.addHabit);
  const toggleHabitCheck = useStore((s) => s.toggleHabitCheck);
  const deleteHabit = useStore((s) => s.deleteHabit);
  const [name, setName] = useState("");

  const days = Array.from({ length: 7 }, (_, i) => addDays(today(), i - 6));
  const add = (value = name) => {
    if (!value.trim()) return;
    addHabit({ name: value.trim() });
    setName("");
  };
  const doneToday = habits.filter((h) => h.checks.some((c) => c.date === today() && c.done)).length;

  return (
    <div>
      <PageHeader
        title="Habits"
        description={
          habits.length
            ? `${doneToday} of ${habits.length} checked in today.`
            : "Small daily check-ins. Tick a day to keep the streak going."
        }
      />

      <form
        className="mb-6 flex max-w-4xl gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          className={cn(inputCls, "flex-1 py-2")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New habit, e.g. Read 20 minutes"
          aria-label="New habit"
        />
        <button type="submit" className={cn(btnPrimary, "px-4")} disabled={!name.trim()}>
          <Plus className="h-4 w-4" /> Add habit
        </button>
      </form>

      {habits.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-border px-6 py-14 text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-section-plan-soft text-section-plan">
            <Repeat className="h-5 w-5" />
          </div>
          <h2 className="font-display text-base font-semibold">Start with one habit</h2>
          <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
            Each habit gets a row for the last seven days. Pick one to begin, or type your own above.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => add(s)}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Plus className="h-3 w-3" /> {s}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="panel max-w-4xl overflow-x-auto">
          <table className="w-full min-w-[36rem] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-[11px] text-muted-foreground">
                <th className="px-4 py-2.5 text-left font-medium">Habit</th>
                {days.map((d) => {
                  const date = new Date(`${d}T12:00:00`);
                  const isToday = d === today();
                  return (
                    <th key={d} className={cn("w-12 py-2 text-center font-medium", isToday && "text-foreground")}>
                      <span className="block">{date.toLocaleDateString(undefined, { weekday: "short" })}</span>
                      <span className={cn("tabular block", isToday ? "font-semibold" : "opacity-70")}>{date.getDate()}</span>
                    </th>
                  );
                })}
                <th className="w-20 px-3 py-2.5 text-right font-medium">Streak</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {habits.map((h) => {
                const streak = streakFor(h);
                const week = days.filter((d) => h.checks.some((c) => c.date === d && c.done)).length;
                return (
                  <tr key={h.id} className="group border-b border-border last:border-b-0">
                    <td className="px-4 py-2.5">
                      <span className="block font-medium">{h.name}</span>
                      <span className="tabular text-[11px] text-muted-foreground">
                        {week} / {h.targetPerWeek || 7} this week
                      </span>
                    </td>
                    {days.map((d) => {
                      const done = h.checks.some((c) => c.date === d && c.done);
                      const isToday = d === today();
                      return (
                        <td key={d} className={cn("py-2 text-center", isToday && "bg-muted/60")}>
                          <button
                            type="button"
                            onClick={() => toggleHabitCheck(h.id, d)}
                            aria-pressed={done}
                            aria-label={`${h.name}, ${new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}`}
                            className={cn(
                              "mx-auto flex h-8 w-8 items-center justify-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              done
                                ? "border-section-plan bg-section-plan text-background"
                                : "border-border bg-card text-transparent hover:border-section-plan/50 hover:text-section-plan/50",
                            )}
                          >
                            <Check className="h-4 w-4" strokeWidth={2.5} />
                          </button>
                        </td>
                      );
                    })}
                    <td className="px-3 py-2.5 text-right">
                      <span
                        className={cn(
                          "tabular inline-flex items-center gap-1 text-sm font-semibold",
                          streak ? "text-section-plan" : "text-muted-foreground",
                        )}
                      >
                        <Flame className="h-3.5 w-3.5" />
                        {streak}
                      </span>
                    </td>
                    <td className="pr-2">
                      <button
                        className={cn(btnIcon, "opacity-0 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100")}
                        onClick={() => deleteHabit(h.id)}
                        aria-label={`Delete ${h.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

HabitsPage.pageHead = () => ({ title: "Habits", description: "Daily check-ins and streaks." });
