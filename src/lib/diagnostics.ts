import { bridge, type DiagnosticsInfo } from "./platform";

function describe(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function forward(label: string, detail: string): void {
  const b = bridge();
  if (!b?.logError) return;
  b.logError(`${label} ${detail}`.slice(0, 4000));
}

/**
 * Send renderer errors to the main-process log. Without this a render crash or
 * a failed IPC leaves no trace anywhere the user can find after a restart.
 * Returns a cleanup function; no-op outside Electron.
 */
export function installErrorReporting(): () => void {
  if (typeof window === "undefined" || !bridge()?.logError) return () => {};

  const onError = (event: ErrorEvent) => {
    const where = event.filename ? ` @ ${event.filename}:${event.lineno}:${event.colno}` : "";
    forward("error:", `${event.message}${where}`);
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    forward("unhandledrejection:", describe(event.reason));
  };

  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}

/** Detached log for caught failures the user should be able to report later. */
export function reportError(label: string, error: unknown): void {
  forward(`${label}:`, describe(error));
}

export type { DiagnosticsInfo };
