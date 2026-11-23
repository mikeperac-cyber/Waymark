import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
import {
  Clock,
  Timer,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  X,
  ListChecks,
  CheckCircle2,
  AlertCircle,
  Activity,
} from "lucide-react";
import { useStore } from "@/lib/store";
import type { Task } from "@/lib/types";
import { PageHeader, Panel, btnPrimary, btnSecondary, btnGhost, btnIcon, inputCls, Checkbox } from "@/components/common";
import { cn } from "@/lib/utils";
import { today, addDays, compareDates, formatDateTime } from "@/lib/dates";
import { toast } from "sonner";

export function FocusPage() {
  const navigate = useNavigate();
  const { taskId = "" } = useParams({ strict: false }) as { taskId?: string };
  const data = useStore((s) => s.data);
  const tasks = data.tasks.filter((t) => !t.archivedAt && t.status !== "done");
  const focusSession = useStore((s) => s.focusSession);
  const startFocusSession = useStore((s) => s.startFocusSession);
  const pauseFocusSession = useStore((s) => s.pauseFocusSession);
  const resumeFocusSession = useStore((s) => s.resumeFocusSession);
  const completeFocusSession = useStore((s) => s.completeFocusSession);
  const discardFocusSession = useStore((s) => s.discardFocusSession);
  const tickFocusSession = useStore((s) => s.tickFocusSession);
  const updateTask = useStore((s) => s.updateTask);
  const pomodoroWorkMinutes = useStore(
    (s) => s.data.settings.premium.pomodoroWorkMinutes,
  );
  const pomodoroSound = useStore((s) => s.data.settings.premium.pomodoroSound);

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(
    taskId ?? null,
  );
  const [breakActive, setBreakActive] = useState(false);
  const timerRef = useRef<number | null>(null);
  const sessionStartRef = useRef<number>(0);

  const selectedTask = tasks.find((t) => t.id === selectedTaskId);

  const workSeconds = pomodoroWorkMinutes * 60;
  const breakSecondsTotal = useStore((s) => s.data.settings.premium.pomodoroBreakMinutes) * 60;
  const totalTarget = breakActive ? breakSecondsTotal : workSeconds;

  const progress =
    totalTarget > 0
      ? Math.min(100, Math.round(((focusSession?.elapsedSeconds ?? 0) / totalTarget) * 100))
      : 0;

  const isRunning = focusSession?.status === "running";
  const isPaused = focusSession?.status === "paused";
  const remaining = Math.max(0, totalTarget - (focusSession?.elapsedSeconds ?? 0));

  const fmt = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m}:${sec.toString().padStart(2, "0")}`;
  };

  // Play completion sound if enabled (Web Audio API — no asset file needed)
  const playSound = useCallback(() => {
    if (!pomodoroSound) return;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.3);
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    } catch {}
  }, [pomodoroSound]);

  useEffect(() => {
    // Re-anchor on the wall clock whenever run/pause state changes, so the
    // timer measures real elapsed time instead of counting (throttled) ticks.
    const baseElapsed = focusSession?.elapsedSeconds ?? 0;
    sessionStartRef.current = Date.now();

    if (!isRunning) return;
    timerRef.current = window.setInterval(() => {
      const wallSeconds = Math.max(0, Math.floor((Date.now() - sessionStartRef.current) / 1000));
      const target = baseElapsed + wallSeconds;
      const prev = useStore.getState().focusSession?.elapsedSeconds ?? 0;
      if (target > prev) tickFocusSession(target - prev);
      const current = useStore.getState().focusSession?.elapsedSeconds ?? target;
      if (totalTarget > 0 && current >= totalTarget) {
        window.clearInterval(timerRef.current!);
        timerRef.current = null;
        playSound();
        completeFocusSession();
        setBreakActive(false);
        toast.success("Focus session complete!", {
          description: `You worked for ${fmt(current)}`,
        });
      }
    }, 1000);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [isRunning, focusSession?.status, totalTarget, tickFocusSession, completeFocusSession, playSound]);

  const start = useCallback(() => {
    if (focusSession?.status === "running") return;
    if (!focusSession) {
      startFocusSession(selectedTaskId, selectedTask?.title ?? "Untitled session", pomodoroWorkMinutes);
    } else {
      resumeFocusSession();
    }
  }, [focusSession, selectedTaskId, selectedTask, startFocusSession, resumeFocusSession, pomodoroWorkMinutes]);

  const toggleBreak = () => {
    setBreakActive((b) => !b);
  };

  const handleTaskChange = (t: Task) => {
    setSelectedTaskId(t.id);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Focus Mode"
        description="Pomodoro timer — single-task, timeboxed, distraction-free."
        actions={
          <div className="flex items-center gap-2">
            <button
              className={btnSecondary}
              onClick={() => navigate({ to: "/tasks" })}
            >
              <ListChecks className="h-4 w-4" /> All tasks
            </button>
          </div>
        }
      />

      {/* Session controls */}
      <Panel
        title="Session"
        hue="plan"
        icon={<Timer className="h-4 w-4" />}
        className="max-w-2xl"
      >
        {/* Task selector */}
        <div className="mb-4 border-b border-border pb-3">
          <label className="mb-2 block text-xs font-medium text-muted-foreground">
            Work on task
          </label>
          <select
            className={cn(inputCls, "w-full")}
            value={selectedTaskId ?? ""}
            onChange={(e) => {
              const id = e.target.value || null;
              setSelectedTaskId(id);
              if (id) navigate({ to: `/focus?task=${id}` });
            }}
          >
            <option value="">No task (freeform session)</option>
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </div>

        {/* Big timer */}
        <div className="flex flex-col items-center justify-center gap-2 py-6">
          <div
            className={cn(
              "relative flex items-center justify-center",
              breakActive ? "text-info" : "text-section-plan",
            )}
          >
            <svg className="w-32 h-32" viewBox="0 0 100 100">
              <circle
                cx="50"
                cy="50"
                r="44"
                stroke="var(--border)"
                strokeWidth="8"
                fill="none"
              />
              <circle
                cx="50"
                cy="50"
                r="44"
                stroke={breakActive ? "var(--info)" : "var(--signal)"}
                strokeWidth="8"
                fill="none"
                strokeDasharray="276"
                strokeDashoffset={`276 - (276 * ${progress / 100})`}
                strokeLinecap="round"
                className="transition-all duration-1000 ease-out"
                transform="rotate(-90 50 50)"
              />
            </svg>
            <span className="absolute text-3xl font-mono font-bold tabular">
              {fmt(focusSession?.elapsedSeconds ?? 0)}
            </span>
          </div>
          <div className="text-xs text-muted-foreground uppercase tracking-wider">
            {breakActive ? "Break time" : "Focus time"}
          </div>
          <div className="text-xs text-muted-foreground">
            {fmt(remaining)} remaining · {progress}% complete
          </div>
        </div>

        {/* Timer controls */}
        <div className="flex items-center justify-center gap-3">
          {!focusSession || focusSession?.status === "idle" || focusSession?.status === "complete" ? (
            <button
              className={btnPrimary}
              onClick={start}
              disabled={focusSession?.status === "complete"}
            >
              {focusSession?.status === "complete" ? (
                <>
                  <CheckCircle2 className="h-4 w-4" /> Start new session
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" /> Start focus
                </>
              )}
            </button>
          ) : (
            <>
              <button className={btnGhost} onClick={pauseFocusSession}>
                <Pause className="h-4 w-4" /> Pause
              </button>
              <button
                className={cn(btnGhost, "text-destructive hover:text-destructive")}
                onClick={() => {
                  window.clearInterval(timerRef.current!);
                  timerRef.current = null;
                  discardFocusSession();
                  setBreakActive(false);
                }}
              >
                <X className="h-4 w-4" /> Discard
              </button>
              {breakActive && (
                <button className={btnSecondary} onClick={toggleBreak}>
                  <SkipForward className="h-4 w-4" /> Skip break
                </button>
              )}
            </>
          )}
        </div>

        {breakActive && (
          <div className="mt-4 flex items-center gap-3 p-3 rounded-lg bg-info-soft text-info border border-info/30">
            <Clock className="h-4 w-4 shrink-0" />
            <span className="text-sm">
              Break in progress — {fmt(remaining)} remaining
            </span>
          </div>
        )}
      </Panel>

      {/* Recent sessions */}
      <Panel
        title="Recent sessions"
        hue="capture"
        icon={<Activity className="h-4 w-4" />}
        className="max-w-2xl"
      >
        {data.focusSessions.slice(0, 10).length === 0 ? (
          <p className="text-sm text-muted-foreground">No sessions yet. Start your first focus block above.</p>
        ) : (
          <div className="space-y-2">
            {data.focusSessions.slice(0, 10).map((s) => (
              <div
                key={s.id}
                className={cn(
                  "row",
                  s.status === "complete" && "bg-success-soft/20 border-success/30",
                )}
              >
                <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full">
                  {s.status === "complete" ? (
                    <CheckCircle2 className="h-3 w-3 text-success" />
                  ) : (
                    <AlertCircle className="h-3 w-3 text-muted-foreground" />
                  )}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm">{s.title}</span>
                <span className="tabular shrink-0 text-[11px] text-muted-foreground">
                  {fmt(s.elapsedSeconds)} / {s.plannedMinutes} min
                </span>
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  {s.status === "complete" ? "Complete" : s.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

FocusPage.pageHead = () => ({
  title: "Focus Mode",
  description: "Pomodoro timer for deep work.",
});
