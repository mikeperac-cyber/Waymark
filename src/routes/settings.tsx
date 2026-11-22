import { useEffect, useRef, useState } from "react";
import { Download, Upload, Bell, RefreshCw, Calendar, Monitor, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import type { WorkspaceData } from "@/lib/types";
import { ACCENTS } from "@/lib/types";
import { parseBackup, serializeWorkspace, downloadTextFile } from "@/lib/backup";
import { today } from "@/lib/dates";
import { bridge, desktopNotify, type BackupEntry } from "@/lib/platform";
import { ExportImportPanel } from "@/components/export-import-panel";
import { downloadICS } from "@/lib/ical";
import { exportSnapshot, generateSnapshotMarkdown, loadSyncStatus } from "@/lib/sync";
import { PageHeader, Button, ConfirmDialog, inputCls, Field } from "@/components/common";

export function SettingsPage() {
  const data = useStore((s) => s.data);
  const updateSettings = useStore((s) => s.updateSettings);
  const replaceAll = useStore((s) => s.replaceAll);
  const file = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<WorkspaceData | null>(null);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const desktop = bridge();

  const refreshBackups = async () => {
    if (!desktop?.listBackups) return;
    try {
      setBackups(await desktop.listBackups());
    } catch {
      toast.error("Could not load local snapshots.");
    }
  };

  useEffect(() => {
    refreshBackups();
  }, []);

  const restoreBackup = async (entry: BackupEntry) => {
    try {
      const text = await desktop?.readBackup?.(entry.name);
      if (!text) throw new Error("Could not read this snapshot.");
      setPending(parseBackup(text));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not restore snapshot");
    }
  };

  return (
    <>
      <PageHeader title="Settings" />
      <div className="max-w-2xl">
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
          </div>
        </section>

        <section className="mb-8 border-t border-border pt-5">
          <h2 className="mb-4 font-display text-lg font-semibold">Workspace & backups</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            {bridge()
              ? "Saved on this computer in the Waymark app data folder."
              : "Saved in this browser on this device."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() =>
                downloadTextFile(`waymark-backup-${today()}.json`, serializeWorkspace(data))
              }
            >
              <Download size={16} />
              Export backup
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
                  Saves a rolling set of up to 10 local snapshots after workspace changes.
                </span>
              </span>
            </label>
          )}
          {desktop?.listBackups && (
            <div className="mt-5">
              <h3 className="mb-2 text-sm font-medium">Local snapshots</h3>
              {!backups.length ? (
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
            accept=".json"
            hidden
            onChange={async (e) => {
              const selected = e.target.files?.[0];
              e.target.value = "";
              if (!selected) return;
              try {
                setPending(parseBackup(await selected.text()));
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

        {bridge() && (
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

        {/* Calendar export */}
        <section className="mb-8 border-t border-border pt-5">
          <h2 className="mb-4 font-display text-lg font-semibold">Calendar</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            Export tasks with due dates as an ICS calendar file — works with Google Calendar, Outlook, and Apple Calendar.
          </p>
          <Button
            onClick={() => {
              const tasks = data.tasks.filter((t) => t.dueDate && !t.archivedAt);
              if (!tasks.length) { toast.error("No tasks with due dates to export."); return; }
              downloadICS(tasks);
              toast.success(`Exported ${tasks.length} task${tasks.length === 1 ? "" : "s"} to calendar.`);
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

        <ExportImportPanel />
      </div>

      <ConfirmDialog
        open={Boolean(pending)}
        onOpenChange={(o) => !o && setPending(null)}
        title="Replace workspace with backup?"
        body="Your current workspace will be replaced. Export a backup first if you want to keep it."
        confirmLabel="Import backup"
        onConfirm={() => {
          if (pending) {
            replaceAll(pending);
            toast.success("Workspace restored");
          }
          setPending(null);
        }}
      />
    </>
  );
}
