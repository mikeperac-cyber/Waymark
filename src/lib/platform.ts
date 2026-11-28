/** Bridge to the Electron main process, exposed by electron/preload.cjs. */
import type { DocFormat } from "./types";

export interface BackupEntry {
  name: string;
  createdAt: string;
  size: number;
}

export interface PickedFile {
  path: string;
  name: string;
  size: number;
  mime: string;
  format: DocFormat;
}

export type SaveTextResult = "saved" | "cancelled" | "failed";

/** workspace:read contract: ok+value distinguishes "no data yet" from failure. */
export type ReadWorkspaceResult =
  | { ok: true; value: string | null }
  | { ok: false; reason: string };

/** Workspace/backup write contract. */
export type WriteResult = { ok: boolean; reason?: string; coalesced?: boolean };

export function normalizeWriteResult(v: unknown): WriteResult {
  if (typeof v === "boolean") return { ok: v };
  if (v && typeof v === "object" && typeof (v as WriteResult).ok === "boolean") return v as WriteResult;
  return { ok: false };
}

/** Tolerates both the old boolean and the new object read contract. */
export function normalizeReadResult(v: unknown): ReadWorkspaceResult {
  if (v === undefined || v === null) return { ok: true, value: null };
  if (typeof v === "string") return { ok: true, value: v };
  if (typeof v === "object") {
    const r = v as ReadWorkspaceResult;
    if (r.ok === true) return { ok: true, value: typeof r.value === "string" ? r.value : null };
    return { ok: false, reason: typeof r.reason === "string" ? r.reason : "io-error" };
  }
  return { ok: true, value: null };
}

export interface DiagnosticsInfo {
  appVersion: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  portable: boolean;
  overridden: boolean;
  userDataDir: string;
  dataFile: string;
  dataSize: number | null;
  dataModifiedAt: string | null;
  itemCount: number | null;
  snapshots: number;
  snapshotBytes: number;
  newestSnapshotAt: string | null;
  lastWriteAt: string | null;
}

/** AI request handed to the main process (see electron/lib/ai.cjs). */
export interface AIChatRequest {
  providerId: string;
  model: string;
  baseUrl: string;
  temperature: number;
  maxTokens: number;
  messages: { role: "system" | "user" | "assistant"; content: string }[];
  /** Set when the caller wants streamed deltas on this id (and can cancel it). */
  requestId?: string;
}

export type AIUsage = { inputTokens: number; outputTokens: number } | null;

export type AIChatResponse =
  | { ok: true; text: string; usage?: AIUsage; streamed?: boolean }
  | { ok: false; error: string };

export type AIModelsResponse = { ok: true; models: string[] } | { ok: false; error: string };

export interface WaymarkBridge {
  isElectron: true;
  readWorkspace: () => ReadWorkspaceResult | string | null;
  writeWorkspace: (value: string) => WriteResult | boolean;
  writeWorkspaceAsync?: (value: string) => Promise<WriteResult | boolean>;
  writeBackup?: (value: string) => Promise<WriteResult | boolean>;
  listBackups?: () => Promise<BackupEntry[]>;
  readBackup?: (name: string) => Promise<string | null>;
  showQuickCapture?: () => Promise<boolean>;
  setQuickCaptureEnabled?: (enabled: boolean) => Promise<boolean>;
  onQuickCapture?: (cb: () => void) => () => void;
  platform: string;
  minimize: () => void;
  maximizeToggle: () => void;
  close: () => void;
  isMaximized: () => Promise<boolean>;
  onMaximizedChange: (cb: (maximized: boolean) => void) => () => void;
  notify: (title: string, body: string) => void;
  openExternal: (url: string) => void;
  setCloseToTray: (enabled: boolean) => void;
  setLaunchAtLogin: (enabled: boolean) => void;
  onOpenUrl: (cb: (url: string) => void) => () => void;
  pickFile?: (filters?: { name: string; extensions: string[] }[]) => Promise<PickedFile | null>;
  openDocument?: (path: string) => Promise<boolean>;
  saveTextFile?: (
    defaultName: string,
    text: string,
    filters?: { name: string; extensions: string[] }[],
  ) => Promise<SaveTextResult>;
  startClipboardPoll?: () => Promise<boolean>;
  stopClipboardPoll?: () => Promise<boolean>;
  onClipboardContent?: (cb: (text: string) => void) => () => void;
  /** Forward a renderer error into the main-process log (desktop only). */
  logError?: (message: string) => void;
  getDiagnostics?: () => Promise<DiagnosticsInfo>;
  aiChat?: (request: AIChatRequest) => Promise<AIChatResponse>;
  aiCancel?: (requestId: string) => Promise<boolean>;
  aiModels?: (request: { providerId: string; baseUrl: string }) => Promise<AIModelsResponse>;
  onAiDelta?: (cb: (payload: { requestId: string; text: string }) => void) => () => void;
  aiKeyStatus?: () => Promise<Record<string, boolean>>;
  aiSetKey?: (providerId: string, key: string) => Promise<boolean>;
  aiClearKey?: (providerId: string) => Promise<boolean>;
  openLogsFolder?: () => Promise<boolean>;
  copyDiagnostics?: () => Promise<boolean>;
}

declare global {
  interface Window {
    waymark?: WaymarkBridge;
  }
}

export function isElectron(): boolean {
  return typeof window !== "undefined" && !!window.waymark?.isElectron;
}

export function bridge(): WaymarkBridge | null {
  return typeof window !== "undefined" ? (window.waymark ?? null) : null;
}

/** Open a URL in the system browser when in Electron, otherwise a new tab. */
export function openUrl(url: string): void {
  const b = bridge();
  if (b) b.openExternal(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}

/** Show a desktop notification, falling back to the web Notification API. */
export function desktopNotify(title: string, body: string): void {
  const b = bridge();
  if (b) {
    b.notify(title, body);
    return;
  }
  if (typeof Notification !== "undefined") {
    if (Notification.permission === "granted") {
      new Notification(title, { body });
    } else if (Notification.permission !== "denied") {
      void Notification.requestPermission().then((p) => {
        if (p === "granted") new Notification(title, { body });
      });
    }
  }
}
