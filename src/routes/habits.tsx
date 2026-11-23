import { useState } from "react";
import { Plus, Trash2, Check } from "lucide-react";
import { useStore } from "@/lib/store";
import { PageHeader, Panel, btnPrimary, btnGhost, inputCls } from "@/components/common";
import { cn } from "@/lib/utils";
import { today, addDays, localDate } from "@/lib/dates";

export function HabitsPage() {
  const data = useStore((s) => s.data);
  const addHabit = useStore((s) => s.addHabit);
  const toggleHabitCheck = useStore((s) => s.toggleHabitCheck);
  const deleteHabit = useStore((s) => s.deleteHabit);
  const [name, setName] = useState("");

  const days: string[] = [];
  for (let i = 6; i >= 0; i--) days.push(addDays(today(), -i));

  const streakFor = (habit: (typeof data.habits)[number]) => {
    let streak = 0;
    let d = today();
    const set = new Set(habit.checks.filter((c) => c.done).map((c) => c.date));
    while (set.has(d)) {
      streak++;
      d = addDays(d, -1);
    }
    return streak;
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Habits" description="Daily check-ins and streaks." />
      <Panel title="Add habit" hue="capture">
        <div className="flex gap-2">
          <input
            className={cn(inputCls, "flex-1")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Read 20 minutes"
            onKeyDown={(e) => {
              if (e.key === "Enter" && name.trim()) {
                addHabit({ name: name.trim() });
                setName("");
              }
            }}
          />
          <button
            className={btnPrimary}
            onClick={() => {
              if (name.trim()) {
                addHabit({ name: name.trim() });
                setName("");
              }
            }}
          >
            <Plus className="h-4 w-4" /> Add
          </button>
        </div>
      </Panel>

      <div className="space-y-4">
        {data.habits.filter((h) => !h.archivedAt).length === 0 && (
          <p className="text-sm text-muted-foreground">No habits yet. Add one above.</p>
        )}
        {data.habits
          .filter((h) => !h.archivedAt)
          .map((h) => (
            <Panel key={h.id} title={h.name} hue="capture">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Streak: {streakFor(h)} days</span>
                <button className={btnGhost} onClick={() => deleteHabit(h.id)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-3 grid grid-cols-7 gap-2">
                {days.map((d) => {
                  const done = h.checks.find((c) => c.date === d)?.done ?? false;
                  return (
                    <button
                      key={d}
                      onClick={() => toggleHabitCheck(h.id, d)}
                      className={cn(
                        "flex h-10 flex-col items-center justify-center rounded-md border text-[10px]",
                        done ? "bg-success text-success-foreground border-success" : "border-border text-muted-foreground hover:bg-muted",
                      )}
                      aria-label={`${d} ${done ? "done" : "not done"}`}
                    >
                      <span>{d.slice(8)}</span>
                      {done && <Check className="h-3 w-3" />}
                    </button>
                  );
                })}
              </div>
            </Panel>
          ))}
      </div>
    </div>
  );
}

HabitsPage.pageHead = () => ({ title: "Habits", description: "Daily check-ins and streaks." });
