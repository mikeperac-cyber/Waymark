import { useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  Upload,
  Bell,
  RefreshCw,
  Calendar,
  Monitor,
  Smartphone,
  ShieldCheck,
  Copy,
  FolderOpen,
  Sparkles,
  KeyRound,
  Trash2,
  PlugZap,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import type { AISettings, WorkspaceData } from "@/lib/types";
import {
  AI_PROVIDERS,
  cloudProviders,
  defaultModelFor,
  getProvider,
  localProviders,
  modelSuggestions,
  resolvedBaseUrl,
} from "@/lib/ai/providers";
import { AI_FEATURES } from "@/lib/ai/features";
import { describeUsage, usageSummary } from "@/lib/ai/ledger";
import { ACCENTS } from "@/lib/types";
import { parseBackup, serializeWorkspace, downloadTextFile } from "@/lib/backup";
import { parseBookmarkFile, bookmarksToLinks, exportBookmarksHtml } from "@/lib/bookmarks";
import { today } from "@/lib/dates";
import { bridge, desktopNotify, openUrl, type BackupEntry, type DiagnosticsInfo } from "@/lib/platform";
import { mergeWorkspaces, describeMerge } from "@/lib/merge";
import { ExportImportPanel } from "@/components/export-import-panel";
import { downloadICS } from "@/lib/ical";
import { exportSnapshot, generateSnapshotMarkdown, loadSyncStatus } from "@/lib/sync";
import { PageHeader, Button, Modal, inputCls, Field, Select, btnSecondary, SaveStatus, LoadingState, ErrorState } from "@/components/common";
import { getWorkspaceHealth } from "@/lib/health";
import { hashPassword } from "@/lib/app-lock";
import { decryptBackup, encryptBackup, isEncryptedBackup } from "@/lib/crypto";
import { cn } from "@/lib/utils";

const CAPTURE_BOOKMARKLET =
  "javascript:location.href='waymark:add?url='+encodeURIComponent(location.href)";

/** Copy without requiring the async clipboard permission (file:// renderers lack it). */
function copyText(text: string): boolean {
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function SettingsPage() {
  const data = useStore((s) => s.data);
  const updateSettings = useStore((s) => s.updateSettings);
  const replaceAll = useStore((s) => s.replaceAll);
  const file = useRef<HTMLInputElement>(null);
  const bookmarksImportFile = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ data: WorkspaceData; source: "file" | "snapshot" } | null>(null);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsInfo | null>(null);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [backupsLoading, setBackupsLoading] = useState(false);
  const [backupsError, setBackupsError] = useState<string | null>(null);
  const [freeSpace, setFreeSpace] = useState<string>("");
  const [backupCheck, setBackupCheck] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [keyStatus, setKeyStatus] = useState<Record<string, boolean>>({});
  const [keySaveStatus, setKeySaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [keyDraft, setKeyDraft] = useState("");
  const [discoveredModels, setDiscoveredModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [appLockPassword, setAppLockPassword] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const desktop = bridge();
  const ai = data.settings.ai;
  const aiProvider = getProvider(ai.providerId);
  useEffect(() => setKeySaveStatus("idle"), [ai.providerId]);
  const updateAi = (patch: Partial<AISettings>) =>
    updateSettings({ ai: { ...data.settings.ai, ...patch } });

  const refreshKeyStatus = async () => {
    try {
      const status = await desktop?.aiKeyStatus?.();
      if (status) setKeyStatus(status);
    } catch {
      setKeyStatus({});
    }
  };

  const saveKey = async () => {
    const key = keyDraft.trim();
    if (!key) return;
    setKeySaveStatus("saving");
    const ok = await desktop?.aiSetKey?.(ai.providerId, key);
    if (ok) {
      setKeyDraft("");
      await refreshKeyStatus();
      setKeySaveStatus("saved");
      toast.success(`Key saved for ${aiProvider?.label ?? ai.providerId}.`);
    } else {
      setKeySaveStatus("error");
      toast.error("Could not save that key. Try again from the desktop app.");
    }
  };

  const clearKey = async () => {
    setKeySaveStatus("saving");
    const ok = await desktop?.aiClearKey?.(ai.providerId);
    await refreshKeyStatus();
    if (ok) {
      setKeySaveStatus("saved");
      toast.success("Key removed.");
    } else {
      setKeySaveStatus("error");
    }
  };

  const testConnection = async () => {
    if (!desktop?.aiChat) {
      toast.error("AI requests need the desktop app.");
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const result = await desktop.aiChat({
        providerId: ai.providerId,
        model: ai.model,
        baseUrl: resolvedBaseUrl(ai.providerId, ai.baseUrl),
        temperature: 0,
        maxTokens: 64,
        messages: [
          { role: "system", content: "You are a connection test. Answer in three words or fewer." },
          { role: "user", content: "Say: connected" },
        ],
      });
      if (result.ok) {
        setTestResult({ ok: true, text: `Connected — the model replied: “${result.text.slice(0, 120)}”` });
      } else {
        setTestResult({ ok: false, text: result.error });
      }
    } catch (error) {
      setTestResult({ ok: false, text: error instanceof Error ? error.message : "Connection failed." });
    } finally {
      setTesting(false);
    }
  };
  const health = useMemo(() => getWorkspaceHealth(data), [data]);
  const preview = useMemo(
    () => (pending ? mergeWorkspaces(data, pending.data) : null),
    [pending, data],
  );

  const handleMerge = () => {
    if (!pending || !preview) return;
    replaceAll(preview.data);
    toast.success(`Merged: ${describeMerge(preview.stats)}`);
    setPending(null);
  };

  const handleReplace = () => {
    if (!pending) return;
    replaceAll(pending.data);
    toast.success("Workspace replaced");
    setPending(null);
  };

  const refreshBackups = async () => {
    if (!desktop?.listBackups) return;
    setBackupsLoading(true);
    setBackupsError(null);
    try {
      setBackups(await desktop.listBackups());
    } catch {
      setBackupsError("Could not load local snapshots.");
    } finally {
      setBackupsLoading(false);
    }
  };

  useEffect(() => {
    refreshBackups();
    void refreshKeyStatus();
    void desktop
      ?.getDiagnostics?.()
      .then(setDiagnostics)
      .catch(() => setDiagnostics(null));
    if (navigator?.storage?.estimate) {
      navigator.storage.estimate().then((e) => {
        const free = (e.quota ?? 0) - (e.usage ?? 0);
        setFreeSpace(`${(free / (1024 * 1024)).toFixed(1)} MB free of ${((e.quota ?? 0) / (1024 * 1024)).toFixed(1)} MB`);
      }).catch(() => setFreeSpace(""));
    }
  }, []);

  const verifyNewestBackup = async () => {
    if (!desktop?.listBackups || !desktop.readBackup) return;
    setVerifying(true);
    setBackupCheck("");
    try {
      const entries = await desktop.listBackups();
      for (const entry of entries) {
        const text = await desktop.readBackup(entry.name);
        if (!text) continue;
        try {
          const parsed = parseBackup(text);
          setBackupCheck(
            `Verified ${entry.name}: ${parsed.links.length} links, ${parsed.tasks.length} tasks, ${parsed.notes.length} notes.`,
          );
          return;
        } catch {
          // Try the next snapshot if this one is unreadable.
        }
      }
      setBackupCheck("No readable snapshot was found.");
    } catch {
      setBackupCheck("Could not verify snapshots.");
    } finally {
      setVerifying(false);
    }
  };

  const restoreBackup = async (entry: BackupEntry) => {
    try {
      const text = await desktop?.readBackup?.(entry.name);
      if (!text) throw new Error("Could not read this snapshot.");
      setPending({ data: parseBackup(text), source: "snapshot" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not restore snapshot");
    }
  };

  return (
    <>
      <PageHeader
        title="Settings"
        description="Appearance, where your workspace lives, reminders, capture shortcuts, and the AI providers you have connected."
      />
      <div className="max-w-3xl">
        <section className="mb-8 border-t border-border pt-5">
          <h2 className="mb-4 font-display text-lg font-semibold">Appearance</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Theme">
              <select
                className={inputCls}
                value={data.settings.theme}
                onChange={(e) =>
                  updateSettings({
                    theme: e.target.value === "dark" ? "dark" : e.target.value === "light" ? "light" : "system",
                  })
                }
              >
                <option value="system">Match system</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </Field>
            <Field label="Accent colour">
              <select
                className={inputCls}
                value={data.settings.accent}
                onChange={(e) =>
                  updateSettings({ accent: e.target.value as WorkspaceData["settings"]["accent"] })
                }
              >
                {ACCENTS.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Week starts on">
              <select
                className={inputCls}
                value={data.settings.weekStartsOn}
                onChange={(e) => updateSettings({ weekStartsOn: e.target.value === "0" ? 0 : 1 })}
              >
                <option value={1}>Monday</option>
                <option value={0}>Sunday</option>
              </select>
            </Field>
            <Field label="Sidebar">
              <select
                className={inputCls}
                value={data.settings.sidebarMode}
                onChange={(e) => updateSettings({ sidebarMode: e.target.value as WorkspaceData["settings"]["sidebarMode"] })}
              >
                <option value="expanded">Expanded (full labels)</option>
                <option value="collapsed">Collapsed (icons only)</option>
                <option value="hidden">Hidden</option>
              </select>
              <p className="mt-1 text-xs text-muted-foreground">
                Toggle anytime with the sidebar button in the title bar, or Ctrl+B.
              </p>
            </Field>
            <Field label="Quick-look peek">
              <select
                className={inputCls}
                value={data.settings.peekStyle ?? "drawer"}
                onChange={(e) =>
                  updateSettings({ peekStyle: e.target.value === "modal" ? "modal" : "drawer" })
                }
              >
                <option value="drawer">Side drawer</option>
                <option value="modal">Centred dialog</option>
              </select>
              <p className="mt-1 text-xs text-muted-foreground">
                The eye button on an item opens it this way without leaving the list.
              </p>
            </Field>
            <Field label="Dashboard reordering">
              <select
                className={inputCls}
                value={data.settings.dashboardReorder ?? "drag"}
                onChange={(e) =>
                  updateSettings({
                    dashboardReorder: e.target.value === "buttons" ? "buttons" : "drag",
                  })
                }
              >
                <option value="drag">Drag and drop</option>
                <option value="buttons">Up and down buttons</option>
              </select>
              <p className="mt-1 text-xs text-muted-foreground">
                Used by Dashboard → Customize to arrange your widgets.
              </p>
            </Field>
          </div>
        </section>

        <section className="mb-8 border-t border-border pt-5">
          <h2 className="mb-4 font-display text-lg font-semibold">Security</h2>
          <div className="space-y-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={Boolean(data.settings.appLock?.enabled)}
                onChange={async (e) => {
                  if (e.target.checked) {
                    if (!appLockPassword) {
                      toast.error("Enter a password first.");
                      return;
                    }
                    updateSettings({ appLock: { enabled: true, passwordHash: await hashPassword(appLockPassword) } });
                    setAppLockPassword("");
                    toast.success("App lock enabled.");
                  } else {
                    updateSettings({ appLock: { enabled: false, passwordHash: null } });
                    toast.success("App lock disabled.");
                  }
                }}
              />
              Enable app lock
            </label>
            <input
              className={inputCls}
              type="password"
              placeholder="App lock password"
              value={appLockPassword}
              onChange={(e) => setAppLockPassword(e.target.value)}
            />
            <label className="block text-xs text-muted-foreground">
              Auto-lock after (minutes, 0 disables)
              <input
                className={cn(inputCls, "mt-1")}
                type="number"
                min={0}
                value={data.settings.appLock?.autoLockMinutes ?? 0}
                onChange={(e) =>
                  updateSettings({
                    appLock: {
                      enabled: Boolean(data.settings.appLock?.enabled),
                      passwordHash: data.settings.appLock?.passwordHash ?? null,
                      autoLockMinutes: Number(e.target.value) || 0,
                    },
                  })
                }
              />
            </label>
          </div>
        </section>

        <section className="mb-8 border-t border-border pt-5">
          <h2 className="mb-4 font-display text-lg font-semibold">Workspace & backups</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            {bridge()
              ? "Saved on this computer in %APPDATA%\\Waymark\\workspace.json."
              : "Saved in this browser on this device."}
          </p>
          {freeSpace && <p className="mb-4 text-xs text-muted-foreground">Storage: {freeSpace}</p>}
          <div className="mb-4 rounded-lg border border-border p-3">
            <div className="mb-2 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-signal" />
              <h3 className="text-sm font-medium">Workspace health</h3>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted-foreground sm:grid-cols-4">
              <span>Links: {health.counts.link}</span>
              <span>Tasks: {health.counts.task}</span>
              <span>Notes: {health.counts.note}</span>
              <span>Docs: {health.counts.doc}</span>
              <span>Archived: {health.archived}</span>
              <span className={health.overdueTasks ? "text-destructive" : ""}>Overdue: {health.overdueTasks}</span>
              <span className={health.staleInboxLinks ? "text-warning" : ""}>Stale inbox: {health.staleInboxLinks}</span>
              <span className={health.duplicateLinks ? "text-warning" : ""}>Duplicate links: {health.duplicateLinks}</span>
              <span className={health.orphanedParents ? "text-destructive" : ""}>Orphaned refs: {health.orphanedParents}</span>
              <span>Untagged: {health.untagged}</span>
            </div>
            {diagnostics && (
              <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-border pt-3 text-xs text-muted-foreground sm:grid-cols-3">
                <span>Items on disk: {diagnostics.itemCount ?? "unreadable"}</span>
                <span>
                  Workspace file:{" "}
                  {diagnostics.dataSize === null
                    ? "missing"
                    : `${(diagnostics.dataSize / 1024).toFixed(1)} KB`}
                </span>
                <span>
                  Last saved:{" "}
                  {diagnostics.dataModifiedAt
                    ? new Date(diagnostics.dataModifiedAt).toLocaleString()
                    : "never"}
                </span>
                <span>
                  Snapshots: {diagnostics.snapshots} ({(diagnostics.snapshotBytes / 1024).toFixed(1)} KB)
                </span>
                <span>
                  Last write: {diagnostics.lastWriteAt ? "this session" : "none this session"}
                </span>
                <span>
                  {diagnostics.portable
                    ? "Portable profile"
                    : diagnostics.overridden
                      ? "Custom profile"
                      : "Installed profile"}
                </span>
              </div>
            )}
            {desktop?.listBackups && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button variant="secondary" onClick={() => void verifyNewestBackup()} disabled={verifying}>
                  <ShieldCheck size={14} /> {verifying ? "Verifying…" : "Verify newest snapshot"}
                </Button>
                {backupCheck && <span className="text-xs text-muted-foreground">{backupCheck}</span>}
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() =>
                downloadTextFile(`waymark-backup-${today()}.json`, serializeWorkspace(data))
              }
            >
              <Download size={16} />
              Export backup
            </Button>
            <Button
              onClick={async () => {
                const password = window.prompt("Password for this encrypted backup:");
                if (!password) return;
                try {
                  const encrypted = await encryptBackup(serializeWorkspace(data), password);
                  downloadTextFile(`waymark-encrypted-${today()}.waymark`, encrypted, "application/octet-stream");
                  toast.success("Encrypted backup exported.");
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : "Could not encrypt backup");
                }
              }}
            >
              <ShieldCheck size={16} />
              Export encrypted backup
            </Button>
            <Button onClick={() => file.current?.click()}>
              <Upload size={16} />
              Import backup
            </Button>
            {desktop?.listBackups && (
              <Button onClick={() => void refreshBackups()}>
                <RefreshCw size={16} />
                Refresh snapshots
              </Button>
            )}
          </div>
          <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
            <Button
              onClick={() => {
                const html = exportBookmarksHtml(data.links);
                downloadTextFile(`waymark-bookmarks-${today()}.html`, html, "text/html");
              }}
            >
              <Download size={16} />
              Export links as bookmarks HTML
            </Button>
            <Button variant="secondary" onClick={() => bookmarksImportFile.current?.click()}>
              <Upload size={16} />
              Import bookmarks HTML
            </Button>
            <input
              ref={bookmarksImportFile}
              type="file"
              accept=".html,.htm"
              hidden
              onChange={async (e) => {
                const selected = e.target.files?.[0];
                e.target.value = "";
                if (!selected) return;
                try {
                  const html = await selected.text();
                  const bookmarks = parseBookmarkFile(html);
                  const links = bookmarksToLinks(bookmarks);
                  if (links.length === 0) {
                    toast.error("No links found in the bookmarks file.");
                    return;
                  }
                  const { addLinks } = useStore.getState();
                  addLinks(
                    links.map((l) => ({ url: l.url, title: l.title, description: l.description, tags: l.tags })),
                  );
                  toast.success(`Imported ${links.length} bookmark${links.length === 1 ? "" : "s"}.`);
                } catch (err) {
                  toast.error("Failed to import bookmarks: " + (err instanceof Error ? err.message : String(err)));
                }
              }}
            />
          </div>
          {desktop && (
            <label className="mt-4 flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={data.settings.autoBackup}
                onChange={(e) => updateSettings({ autoBackup: e.target.checked })}
              />
              <span>
                Automatic snapshots
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Keeps the 10 most recent snapshots plus one per day for 30 days, taken after
                  workspace changes. A snapshot is also written before a write that would empty the
                  workspace.
                </span>
              </span>
            </label>
          )}
          {desktop?.listBackups && (
            <div className="mt-5">
              <h3 className="mb-2 text-sm font-medium">Local snapshots</h3>
              {backupsLoading ? (
                <LoadingState label="Loading snapshots…" />
              ) : backupsError ? (
                <ErrorState title="Snapshots unavailable" body={backupsError} onRetry={() => void refreshBackups()} />
              ) : !backups.length ? (
                <p className="text-xs text-muted-foreground">No automatic snapshots yet.</p>
              ) : (
                <div className="divide-y divide-border rounded-md border border-border">
                  {backups.map((entry) => (
                    <div key={entry.name} className="flex flex-wrap items-center gap-3 px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm">{new Date(entry.createdAt).toLocaleString()}</p>
                        <p className="text-xs text-muted-foreground">
                          {(entry.size / 1024).toFixed(1)} KB · {entry.name}
                        </p>
                      </div>
                      <Button onClick={() => void restoreBackup(entry)}>Restore</Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <input
            ref={file}
            type="file"
            accept=".json,.waymark"
            hidden
            onChange={async (e) => {
              const selected = e.target.files?.[0];
              e.target.value = "";
              if (!selected) return;
              try {
                let text = await selected.text();
                if (isEncryptedBackup(text)) {
                  const password = window.prompt("Password for this encrypted backup:");
                  if (!password) return;
                  text = await decryptBackup(text, password);
                }
                setPending({ data: parseBackup(text), source: "file" });
              } catch (error) {
                toast.error(error instanceof Error ? error.message : "Could not import backup");
              }
            }}
          />
        </section>

        <section className="mb-8 border-t border-border pt-5">
          <h2 className="mb-4 font-display text-lg font-semibold">Reminders</h2>
          <label className="mb-3 flex items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={data.settings.notifications}
              onChange={async (e) => {
                const enabled = e.target.checked;
                if (enabled && !bridge() && typeof Notification !== "undefined") {
                  const permission = await Notification.requestPermission();
                  if (permission !== "granted") {
                    toast.error("Notifications are blocked by your browser");
                    return;
                  }
                }
                updateSettings({ notifications: enabled });
              }}
            />
            Desktop notifications
          </label>
          <Button onClick={() => desktopNotify("Waymark", "Your reminders are ready.")}>
            <Bell size={14} />
            Test notification
          </Button>
        </section>

        <section className="mb-8 border-t border-border pt-5">
          <h2 className="mb-4 font-display text-lg font-semibold">Tidying up</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="After merging, the other copy is">
              <select
                className={inputCls}
                value={data.settings.mergeMode}
                onChange={(e) =>
                  updateSettings({ mergeMode: e.target.value === "archive" ? "archive" : "delete" })
                }
              >
                <option value="delete">Deleted</option>
                <option value="archive">Archived</option>
              </select>
            </Field>
            <Field label="Archive completed tasks after">
              <select
                className={inputCls}
                value={data.settings.autoArchiveDoneTasksDays}
                onChange={(e) => updateSettings({ autoArchiveDoneTasksDays: Number(e.target.value) })}
              >
                <option value={0}>Never</option>
                {[7, 14, 30, 90].map((d) => (
                  <option key={d} value={d}>
                    {d} days
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </section>

        <section className="mb-8 border-t border-border pt-5">
          <div className="mb-1 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-signal" />
            <h2 className="font-display text-lg font-semibold">AI &amp; providers (bring your own key)</h2>
          </div>
          <p className="mb-4 text-sm text-muted-foreground">
            Ten features across Waymark — copilot, smart capture, summaries and tags, task breakdowns,
            tool verdicts, weekly digests, related items, journal reflection, day planning and writing.
            Requests go straight from this computer to the provider you choose. Nothing runs until you
            press a button. Keys are kept in the app data folder, encrypted with the Windows keychain,
            and are never written into workspace backups or exports.
          </p>
          {!desktop?.aiChat && (
            <p className="mb-4 rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-xs text-warning">
              AI requests need the Waymark desktop app. Preferences below are still saved.
            </p>
          )}
          <label className="mb-4 flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={ai.enabled}
              onChange={(e) => updateAi({ enabled: e.target.checked })}
            />
            <span>
              Enable AI features
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Off by default. Turning this off hides every AI action without deleting your key.
              </span>
            </span>
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Provider">
              <select
                className={inputCls}
                value={ai.providerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setTestResult(null);
                  updateAi({ providerId: id, model: defaultModelFor(id), baseUrl: "" });
                }}
              >
                <optgroup label="Local (nothing leaves your machine)">
                  {localProviders().map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Cloud providers">
                  {cloudProviders().map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </optgroup>
              </select>
              {aiProvider && <p className="mt-1 text-xs text-muted-foreground">{aiProvider.hint}</p>}
            </Field>

            <Field label="Model">
              <input
                className={inputCls}
                list="ai-model-suggestions"
                value={ai.model}
                placeholder={aiProvider?.defaultModel || "model-name"}
                onChange={(e) => updateAi({ model: e.target.value })}
              />
              <datalist id="ai-model-suggestions">
                {[...new Set([...modelSuggestions(ai.providerId), ...discoveredModels])].map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                <span>Any model id your provider accepts.</span>
                <button
                  type="button"
                  className="underline hover:text-foreground"
                  disabled={loadingModels || !desktop?.aiModels}
                  onClick={() => {
                    if (!desktop?.aiModels) return;
                    setLoadingModels(true);
                    void desktop
                      .aiModels({ providerId: ai.providerId, baseUrl: resolvedBaseUrl(ai.providerId, ai.baseUrl) })
                      .then((result) => {
                        if (result.ok) {
                          setDiscoveredModels(result.models);
                          toast.success(`Found ${result.models.length} models`);
                        } else {
                          toast.error(result.error);
                        }
                      })
                      .finally(() => setLoadingModels(false));
                  }}
                >
                  {loadingModels ? "Loading…" : "Load models from provider"}
                </button>
              </p>
            </Field>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label={aiProvider?.baseUrl ? "Base URL (optional override)" : "Base URL (required)"}>
              <input
                className={inputCls}
                value={ai.baseUrl}
                placeholder={aiProvider?.baseUrl || "https://your-host/v1"}
                onChange={(e) => updateAi({ baseUrl: e.target.value })}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                {aiProvider?.baseUrl
                  ? `Leave empty to use ${aiProvider.baseUrl}.`
                  : "For Azure use the resource endpoint; for custom servers include /v1."}
              </p>
            </Field>
            <Field label={aiProvider?.requiresKey === false ? "API key (optional)" : "API key"}>
              <div className="flex gap-2">
                <input
                  className={inputCls}
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={keyDraft}
                  placeholder={keyStatus[ai.providerId] ? "•••••••• saved — enter a new key to replace" : "Paste the provider's key"}
                  onChange={(e) => setKeyDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void saveKey();
                    }
                  }}
                />
                <Button onClick={() => void saveKey()} disabled={!keyDraft.trim() || !desktop?.aiSetKey}>
                  <KeyRound size={14} /> Save
                </Button>
                {keyStatus[ai.providerId] && (
                  <Button variant="ghost" onClick={() => void clearKey()} title="Remove saved key">
                    <Trash2 size={14} />
                  </Button>
                )}
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                <SaveStatus status={keySaveStatus} />
                <span>{keyStatus[ai.providerId] ? "A key is saved for this provider." : "No key saved for this provider."}</span>
                {aiProvider?.docs && (
                  <button
                    type="button"
                    className="underline hover:text-foreground"
                    onClick={() => openUrl(aiProvider.docs!)}
                  >
                    Get a key
                  </button>
                )}
              </p>
            </Field>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Field label={`Temperature (${ai.temperature.toFixed(1)})`}>
              <input
                type="range"
                min="0"
                max="1.5"
                step="0.1"
                value={String(ai.temperature)}
                onChange={(e) => updateAi({ temperature: Number(e.target.value) })}
                className="w-full accent-[var(--primary)]"
              />
            </Field>
            <Field label="Max response tokens">
              <input
                className={inputCls}
                type="number"
                min="64"
                max="32768"
                value={String(ai.maxTokens)}
                onChange={(e) => updateAi({ maxTokens: Math.max(64, Math.min(32768, Number(e.target.value) || 1200)) })}
              />
            </Field>
            <Field label="Answer style">
              <select
                className={inputCls}
                value={ai.concise ? "concise" : "detailed"}
                onChange={(e) => updateAi({ concise: e.target.value === "concise" })}
              >
                <option value="concise">Concise</option>
                <option value="detailed">Detailed</option>
              </select>
            </Field>
          </div>

          <div className="mt-6 border-t border-border pt-4">
            <h3 className="font-display text-sm font-semibold">Editor actions</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Inside notes, documents, journal entries, tasks and every other text field. Choose a
              model per tier; leave a field empty to use the main model.
            </p>
            <div className="mt-3 grid gap-4 sm:grid-cols-3">
              <Field label="Fast (spellcheck, titles)">
                <input
                  className={inputCls}
                  value={ai.perFeatureModel?.["write:fast"] ?? ""}
                  placeholder={ai.model || "main model"}
                  onChange={(e) =>
                    updateAi({
                      perFeatureModel: { ...(ai.perFeatureModel ?? {}), "write:fast": e.target.value },
                    })
                  }
                />
              </Field>
              <Field label="Standard (rewrites, tables)">
                <input
                  className={inputCls}
                  value={ai.perFeatureModel?.["write:standard"] ?? ""}
                  placeholder={ai.model || "main model"}
                  onChange={(e) =>
                    updateAi({
                      perFeatureModel: { ...(ai.perFeatureModel ?? {}), "write:standard": e.target.value },
                    })
                  }
                />
              </Field>
              <Field label="Deep (expand, brainstorm)">
                <input
                  className={inputCls}
                  value={ai.perFeatureModel?.["write:deep"] ?? ""}
                  placeholder={ai.model || "main model"}
                  onChange={(e) =>
                    updateAi({
                      perFeatureModel: { ...(ai.perFeatureModel ?? {}), "write:deep": e.target.value },
                    })
                  }
                />
              </Field>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="How you write (optional)">
                <textarea
                  className={cn(inputCls, "min-h-20")}
                  value={ai.voice ?? ""}
                  onChange={(e) => updateAi({ voice: e.target.value })}
                  placeholder="e.g. short sentences, no jargon, dry humour, British spelling…"
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Sent with editor actions so rewrites sound like you. Stays in this workspace.
                  {ai.voiceSamples?.length
                    ? ` ${ai.voiceSamples.length} recent accepted edit${ai.voiceSamples.length === 1 ? "" : "s"} kept as style samples.`
                    : " Accepted rewrites are added automatically as short samples."}
                </p>
                {(ai.voiceSamples?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    className="mt-1 text-[11px] text-muted-foreground underline hover:text-foreground"
                    onClick={() => updateAi({ voiceSamples: [] })}
                  >
                    Forget the style samples
                  </button>
                )}
              </Field>
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={Boolean(ai.redact)}
                  onChange={(e) => updateAi({ redact: e.target.checked })}
                />
                <span>
                  Redact before sending
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Masks links, email addresses and long numbers in editor payloads. The exact text
                    that will be sent is always visible from the AI menu.
                  </span>
                </span>
              </label>
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={ai.streaming}
                onChange={(e) => updateAi({ streaming: e.target.checked })}
              />
              <span>
                Stream answers
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Text appears as it is written and can be stopped. Turning this off waits for the whole answer.
                </span>
              </span>
            </label>
            <div>
              <p className="text-sm">Spend on this machine</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {describeUsage(usageSummary(data.aiUsage ?? [], today()))}
              </p>
              {(data.aiUsage ?? []).length > 0 && (
                <button
                  type="button"
                  className="mt-1 text-[11px] text-muted-foreground underline hover:text-foreground"
                  onClick={() => useStore.getState().clearAIUsage()}
                >
                  Clear ledger
                </button>
              )}
            </div>
          </div>

          <div className="mt-4">
            <p className="text-sm">Model per feature</p>
            <p className="mb-2 text-xs text-muted-foreground">
              Optional. Leave empty to use the model above — a cheap model for tagging and a stronger one for
              writing keeps the bill down.
            </p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {AI_FEATURES.map((feature) => (
                <label key={feature.id} className="text-xs">
                  <span className="mb-1 block text-muted-foreground">{feature.title}</span>
                  <input
                    className={inputCls}
                    list="ai-model-suggestions"
                    placeholder={ai.model}
                    value={ai.perFeatureModel?.[feature.id] ?? ""}
                    onChange={(e) =>
                      updateAi({
                        perFeatureModel: { ...(ai.perFeatureModel ?? {}), [feature.id]: e.target.value },
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button onClick={() => void testConnection()} disabled={testing || !desktop?.aiChat || !ai.enabled}>
              <PlugZap size={14} /> {testing ? "Testing…" : "Test connection"}
            </Button>
            <Link to="/ai" className={btnSecondary}>
              <Sparkles size={14} /> Open AI Studio
            </Link>
            {testResult && (
              <span className={testResult.ok ? "text-xs text-success" : "text-xs text-destructive"}>
                {testResult.text}
              </span>
            )}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            {AI_PROVIDERS.length} providers supported, including any OpenAI-compatible endpoint. A
            provider only ever receives the text of the action you run.
          </p>
        </section>

        {bridge() && (
          <>
            <section className="border-t border-border pt-5">
              <h2 className="mb-4 font-display text-lg font-semibold">Premium features</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Pomodoro work interval (minutes)">
                  <input
                    className={inputCls}
                    type="number"
                    min="1"
                    max="120"
                    value={String(data.settings.premium.pomodoroWorkMinutes)}
                    onChange={(e) =>
                      updateSettings({
                        premium: {
                          ...data.settings.premium,
                          pomodoroWorkMinutes: Math.max(1, Math.min(120, Number(e.target.value) || 1)),
                        },
                      })
                    }
                  />
                </Field>
                <Field label="Pomodoro break interval (minutes)">
                  <input
                    className={inputCls}
                    type="number"
                    min="1"
                    max="60"
                    value={String(data.settings.premium.pomodoroBreakMinutes)}
                    onChange={(e) =>
                      updateSettings({
                        premium: {
                          ...data.settings.premium,
                          pomodoroBreakMinutes: Math.max(1, Math.min(60, Number(e.target.value) || 1)),
                        },
                      })
                    }
                  />
                </Field>
              </div>
              <label className="mt-4 flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={data.settings.premium.showUpNext}
                  onChange={(e) =>
                    updateSettings({
                      premium: { ...data.settings.premium, showUpNext: e.target.checked },
                    })
                  }
                />
                <span>
                  Show "up next" task suggestion on dashboard
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Suggests the most urgent open task when you open Waymark.
                  </span>
                </span>
              </label>
              <label className="mt-3 flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={data.settings.premium.pomodoroSound}
                  onChange={(e) =>
                    updateSettings({
                      premium: { ...data.settings.premium, pomodoroSound: e.target.checked },
                    })
                  }
                />
                <span>
                  Play sound when a focus session ends
                </span>
              </label>
              <label className="mt-3 flex items-start gap-3 text-sm">
                <span className="shrink-0 text-xs font-medium text-muted-foreground">Default journal mood</span>
                <Select
                  value={data.settings.premium.defaultJournalMood}
                  options={[
                    { value: "great", label: "Great 😄" },
                    { value: "good", label: "Good 🙂" },
                    { value: "okay", label: "Okay 😐" },
                    { value: "rough", label: "Rough 😞" },
                    { value: "bad", label: "Bad 😔" },
                  ]}
                  onChange={(v) =>
                    updateSettings({
                      premium: { ...data.settings.premium, defaultJournalMood: v },
                    })
                  }
                />
              </label>
            </section>
            <section className="border-t border-border pt-5">
              <h2 className="mb-4 font-display text-lg font-semibold">Desktop</h2>
              <label className="mb-3 flex gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={data.settings.closeToTray}
                  onChange={(e) => {
                    updateSettings({ closeToTray: e.target.checked });
                    bridge()?.setCloseToTray(e.target.checked);
                  }}
                />
                Close to system tray
              </label>
              <label className="mb-3 flex gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={data.settings.launchAtLogin}
                  onChange={(e) => {
                    updateSettings({ launchAtLogin: e.target.checked });
                    bridge()?.setLaunchAtLogin(e.target.checked);
                  }}
                />
                Start with Windows
              </label>
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={data.settings.quickCaptureEnabled}
                  onChange={(e) => updateSettings({ quickCaptureEnabled: e.target.checked })}
                />
                <span>
                  Quick capture hotkey
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Press Ctrl+Shift+W anywhere to jot down a link, task or note.
                  </span>
                </span>
              </label>
            </section>
          </>
        )}

        {/* Quick Capture NLP + Clipboard Monitor */}
        <section className="mb-8 border-t border-border pt-5">
          <h2 className="mb-4 font-display text-lg font-semibold">Quick Capture</h2>
          <label className="mb-3 flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={data.settings.nlpQuickCapture}
              onChange={(e) => updateSettings({ nlpQuickCapture: e.target.checked })}
            />
            <span>
              Natural-language capture
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Parse syntax like "buy milk tomorrow !high #errands" into structured tasks automatically.
              </span>
            </span>
          </label>
          <label className="mb-3 flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={data.settings.clipboardMonitor}
              onChange={(e) => updateSettings({ clipboardMonitor: e.target.checked })}
            />
            <span>
              <Monitor className="mb-0.5 mr-1 inline h-3.5 w-3.5 text-muted-foreground" />
              Clipboard monitor
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Detect URLs or text copied to your clipboard and offer Quick Capture (desktop only).
              </span>
            </span>
          </label>
        </section>

        {/* Browser capture */}
        <section className="mb-8 border-t border-border pt-5">
          <h2 className="mb-4 font-display text-lg font-semibold">Browser capture</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            Open <span className="font-mono text-xs">#/capture?url=…</span> to save a page from
            inside Waymark, or use a bookmarklet that hands the current page to the desktop app.
          </p>
          <div className="mb-3 rounded-md border border-border bg-background p-3">
            <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Bookmarklet
            </p>
            <code className="block break-all font-mono text-xs">
              {CAPTURE_BOOKMARKLET}
            </code>
            <Button
              variant="secondary"
              className="mt-2"
              onClick={() => {
                if (copyText(CAPTURE_BOOKMARKLET)) {
                  toast.success("Bookmarklet copied. Paste it as a bookmark URL.");
                } else {
                  toast.error("Could not copy to the clipboard.");
                }
              }}
            >
              <Copy size={16} /> Copy bookmarklet
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            It opens <span className="font-mono">waymark:add?url=…</span>, which the app turns into a
            saved link. If you would rather not use a bookmark, drag any link into Waymark instead.
          </p>
        </section>

        {/* Calendar export */}
        <section className="mb-8 border-t border-border pt-5">
          <h2 className="mb-4 font-display text-lg font-semibold">Calendar</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            Export tasks with due dates as an ICS calendar file — works with Google Calendar, Outlook, and Apple Calendar.
          </p>
          <Button
            onClick={() => {
              const tasks = data.tasks.filter((t) => t.dueDate && !t.archivedAt);
              if (!tasks.length && !data.tasks.some((t) => t.subtasks?.some((s) => s.dueDate && !s.archivedAt))) { toast.error("No tasks with due dates to export."); return; }
              // downloadICS flattens subtasks internally; count every dated task.
              const count = (list: typeof data.tasks): number =>
                list.reduce((n, t) => n + (t.dueDate && !t.archivedAt ? 1 : 0) + (t.subtasks?.length ? count(t.subtasks) : 0), 0);
              const total = count(data.tasks);
              downloadICS(data.tasks);
              toast.success(`Exported ${total} task${total === 1 ? "" : "s"} to calendar.`);
            }}
          >
            <Calendar size={16} />
            Export tasks to calendar (.ics)
          </Button>
        </section>

        {/* Sync & Snapshots */}
        <section className="mb-8 border-t border-border pt-5">
          <h2 className="mb-4 font-display text-lg font-semibold">Sync &amp; Snapshots</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            Export a portable snapshot to transfer your workspace to another device.
            Import it on the other device via the backup section above.
          </p>
          <div className="mb-3 text-xs text-muted-foreground">
            Device ID: <span className="font-mono">{loadSyncStatus().deviceId}</span>
            {loadSyncStatus().lastExportAt && (
              <span className="ml-3">Last export: {new Date(loadSyncStatus().lastExportAt!).toLocaleDateString()}</span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => { const f = exportSnapshot(data); toast.success(`Snapshot saved: ${f}`); }}>
              <Smartphone size={16} /> Export snapshot
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                const md = generateSnapshotMarkdown(data);
                downloadTextFile(`waymark-summary-${today()}.md`, md, "text/markdown");
                toast.success("Summary exported.");
              }}
            >
              <Download size={16} /> Export summary
            </Button>
          </div>
        </section>

        {desktop?.getDiagnostics && (
          <section className="mb-8 border-t border-border pt-5">
            <h2 className="mb-4 font-display text-lg font-semibold">Troubleshooting</h2>
            <p className="mb-3 text-sm text-muted-foreground">
              Renderer errors and failed saves are written to <code>waymark.log</code> in the data
              folder. The diagnostics report lists versions, paths and counts only — no item content.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={async () => {
                  try {
                    setDiagnostics(await desktop.getDiagnostics!());
                    toast.success("Diagnostics refreshed");
                  } catch {
                    toast.error("Could not read diagnostics");
                  }
                }}
              >
                <RefreshCw size={16} /> Refresh diagnostics
              </Button>
              <Button
                onClick={async () => {
                  const ok = await desktop.copyDiagnostics?.();
                  if (ok) toast.success("Diagnostics copied to the clipboard");
                  else toast.error("Could not copy diagnostics");
                }}
              >
                <Copy size={16} /> Copy diagnostics
              </Button>
              <Button onClick={() => void desktop.openLogsFolder?.()}>
                <FolderOpen size={16} /> Open data folder
              </Button>
            </div>
          </section>
        )}

        <ExportImportPanel />
      </div>

      <Modal
        open={Boolean(pending)}
        onOpenChange={(o) => !o && setPending(null)}
        title={pending?.source === "snapshot" ? "Restore this snapshot" : "Import this backup"}
      >
        <p className="text-sm text-muted-foreground">
          Merging keeps what you already have and adds anything newer from the{" "}
          {pending?.source === "snapshot" ? "snapshot" : "file"}. Nothing is deleted by a merge.
        </p>
        {preview && <p className="mt-2 text-sm">{describeMerge(preview.stats)}</p>}
        <p className="mt-3 text-xs text-muted-foreground">
          Replacing discards your current workspace first. Your preferences on this machine are kept
          either way, and a snapshot of the current workspace is written before a replacement.
        </p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => setPending(null)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={handleReplace}>
            Replace workspace
          </Button>
          <Button variant="primary" onClick={handleMerge}>
            Merge into workspace
          </Button>
        </div>
      </Modal>
    </>
  );
}
