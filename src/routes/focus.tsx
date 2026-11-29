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
import { PageHeader, btnPrimary, btnSecondary, btnGhost, inputCls } from "@/components/common";
import { cn } from "@/lib/utils";
import { today, localDate, formatDateTime } from "@/lib/dates";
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
    if (!focusSession || focusSession.status === "complete") {
      startFocusSession(selectedTaskId, breakActive ? "Break" : (selectedTask?.title ?? "Untitled session"), breakActive ? breakSecondsTotal / 60 : pomodoroWorkMinutes);
    } else {
      resumeFocusSession();
    }
  }, [focusSession, selectedTaskId, selectedTask, startFocusSession, resumeFocusSession, pomodoroWorkMinutes, breakActive, breakSecondsTotal]);

  const toggleBreak = () => {
    setBreakActive((b) => !b);
  };

  const handleTaskChange = (t: Task) => {
    setSelectedTaskId(t.id);
  };

  const idle = !focusSession || focusSession.status === "complete";
  const shown = idle ? totalTarget : remaining;
  const R = 46;
  const C = 2 * Math.PI * R;
  const todays = data.focusSessions.filter((s) => s.completedAt && localDate(new Date(s.completedAt)) === today());
  const todayMinutes = Math.round(todays.reduce((n, s) => n + s.elapsedSeconds, 0) / 60);
  const hue = breakActive ? "var(--info)" : "var(--section-plan)";

  return (
    <div>
      <PageHeader
        title="Focus Mode"
        description="One task, one timebox. Pick what you're working on and start the clock."
        actions={
          <button className={btnSecondary} onClick={() => navigate({ to: "/tasks" })}>
            <ListChecks className="h-4 w-4" /> All tasks
          </button>
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <section className="panel flex flex-col items-center px-6 pb-8 pt-6">
          {/* Mode only changes while the clock is stopped. */}
          <div role="radiogroup" aria-label="Timer mode" className="flex rounded-full bg-muted p-1">
            {([false, true] as const).map((isBreak) => (
              <button
                key={String(isBreak)}
                type="button"
                role="radio"
                aria-checked={breakActive === isBreak}
                disabled={!idle}
                onClick={() => setBreakActive(isBreak)}
                className={cn(
                  "rounded-full px-4 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed",
                  breakActive === isBreak
                    ? "bg-card text-foreground shadow-card"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {isBreak ? `Break · ${breakSecondsTotal / 60} min` : `Focus · ${pomodoroWorkMinutes} min`}
              </button>
            ))}
          </div>

          <div className="relative my-8 flex h-64 w-64 items-center justify-center">
            <svg className="absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 100 100" aria-hidden>
              <circle cx="50" cy="50" r={R} stroke="var(--muted)" strokeWidth="3" fill="none" />
              <circle
                cx="50"
                cy="50"
                r={R}
                stroke={hue}
                strokeWidth="3"
                fill="none"
                strokeDasharray={C}
                strokeDashoffset={C * (1 - progress / 100)}
                strokeLinecap="round"
                className="transition-[stroke-dashoffset] duration-1000 ease-linear"
              />
            </svg>
            <div className="text-center">
              <div className="tabular font-display text-6xl font-semibold tracking-[-0.03em]" role="timer">
                {fmt(shown)}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {idle
                  ? breakActive
                    ? "Ready for a break"
                    : "Ready when you are"
                  : isPaused
                    ? "Paused"
                    : `${progress}% · ${breakActive ? "on break" : "focusing"}`}
              </div>
            </div>
          </div>

          <label className="w-full max-w-sm">
            <span className="mb-1.5 block text-center text-xs font-medium text-muted-foreground">Working on</span>
            <select
              className={cn(inputCls, "text-center")}
              value={selectedTaskId ?? ""}
              disabled={!idle}
              onChange={(e) => {
                const id = e.target.value || null;
                setSelectedTaskId(id);
                if (id) navigate({ to: `/focus?task=${id}` });
              }}
            >
              <option value="">Nothing specific (freeform)</option>
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </label>

          <div className="mt-6 flex items-center gap-2">
            {idle ? (
              <button className={cn(btnPrimary, "px-5 py-2")} onClick={start}>
                <Play className="h-4 w-4" /> {breakActive ? "Start break" : "Start focus"}
              </button>
            ) : (
              <>
                {isRunning ? (
                  <button className={cn(btnPrimary, "px-5 py-2")} onClick={pauseFocusSession}>
                    <Pause className="h-4 w-4" /> Pause
                  </button>
                ) : (
                  <button className={cn(btnPrimary, "px-5 py-2")} onClick={resumeFocusSession}>
                    <Play className="h-4 w-4" /> Resume
                  </button>
                )}
                <button
                  className={cn(btnGhost, "hover:text-destructive")}
                  onClick={() => {
                    window.clearInterval(timerRef.current!);
                    timerRef.current = null;
                    discardFocusSession();
                  }}
                >
                  <X className="h-4 w-4" /> {breakActive ? "End break" : "Discard"}
                </button>
              </>
            )}
          </div>
        </section>

        <aside className="flex flex-col gap-6">
          <section>
            <h2 className="mb-2.5 font-display text-sm font-semibold">Today</h2>
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border">
              <div className="bg-card px-3 py-2.5">
                <dt className="text-[11px] text-muted-foreground">Sessions</dt>
                <dd className="tabular font-display text-xl font-semibold">{todays.length}</dd>
              </div>
              <div className="bg-card px-3 py-2.5">
                <dt className="text-[11px] text-muted-foreground">Focused</dt>
                <dd className="tabular font-display text-xl font-semibold">
                  {todayMinutes}
                  <span className="ml-0.5 text-xs font-normal text-muted-foreground">min</span>
                </dd>
              </div>
            </dl>
          </section>

          <section>
            <h2 className="mb-1.5 font-display text-sm font-semibold">Recent sessions</h2>
            {data.focusSessions.length === 0 ? (
              <div className="flex items-start gap-2.5 rounded-lg border border-dashed border-border p-3 text-xs leading-relaxed text-muted-foreground">
                <Timer className="mt-0.5 h-4 w-4 shrink-0" />
                Finished sessions land here with their task and time.
              </div>
            ) : (
              <ul className="-mx-2.5">
                {data.focusSessions.slice(0, 8).map((s) => (
                  <li key={s.id} className="row">
                    {s.status === "complete" ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                    ) : (
                      <AlertCircle className="h-4 w-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{s.title}</span>
                      {s.completedAt && (
                        <span className="block text-[11px] text-muted-foreground">{formatDateTime(s.completedAt)}</span>
                      )}
                    </span>
                    <span className="tabular shrink-0 text-[11px] text-muted-foreground">{fmt(s.elapsedSeconds)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

FocusPage.pageHead = () => ({
  title: "Focus Mode",
  description: "Pomodoro timer for deep work.",
});
