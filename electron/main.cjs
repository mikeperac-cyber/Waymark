const { app, BrowserWindow, ipcMain, shell, Notification, Tray, Menu, nativeImage, globalShortcut, dialog, clipboard, safeStorage } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const { validateWorkspaceJson, countWorkspaceItems, isDestructiveWipe } = require("./lib/payload.cjs");
const { backupFileName, preWipeFileName, isSnapshotName, selectBackupsToDelete } = require("./lib/rotation.cjs");
const { extractUrlArg, extractProtocolUrl } = require("./lib/argv.cjs");
const { resolveUserData } = require("./lib/paths.cjs");
const { formatDiagnostics } = require("./lib/diagnostics.cjs");
const ai = require("./lib/ai.cjs");

const MAX_LOG_BYTES = 512 * 1024;

function logFilePath() {
  return path.join(app.getPath("userData"), "waymark.log");
}

// Bounded diagnostic log: stderr plus a file under userData (no console is
// attached when the packaged portable .exe is launched from a shortcut).
function logError(message) {
  const line = `[${new Date().toISOString()}] ${message}`;
  console.error(line);
  try {
    const logPath = logFilePath();
    try {
      if (fs.existsSync(logPath) && fs.statSync(logPath).size > MAX_LOG_BYTES) {
        // Rotate rather than truncate: the crash that fills the log is usually
        // the one worth reading, and truncation destroyed it.
        const rotated = `${logPath}.1`;
        try {
          fs.unlinkSync(rotated);
        } catch {}
        fs.renameSync(logPath, rotated);
      }
    } catch {}
    fs.appendFileSync(logPath, `${line}\n`, "utf8");
  } catch {}
}

process.on("uncaughtException", (err) => {
  logError(`[waymark] uncaught exception: ${err && err.message} ${err && err.stack}`);
});
process.on("unhandledRejection", (reason) => {
  logError(`[waymark] unhandled rejection: ${reason}`);
});

let clipboardTimer = null;
let lastClipboardText = "";

let window = null;
let tray = null;
let quitting = false;
let closeToTray = true;
// Last payload known to be on disk (read cache); only updated after a successful write.
let latestPersistedPayload = null;
// Newest payload handed to the writer; used to coalesce stale queued writes.
let latestQueuedPayload = null;
let writeChain = Promise.resolve(true);
let tmpCounter = 0;
let lastWriteAt = null;
let userDataLocation = { dir: null, portable: false, overridden: false };
const documentFileTypes = {
  ".docx": {
    format: "docx",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  },
  ".xlsx": {
    format: "xlsx",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  },
  ".pdf": { format: "pdf", mime: "application/pdf" },
  ".txt": { format: "txt", mime: "text/plain" },
  ".md": { format: "md", mime: "text/markdown" },
};

app.setName("Waymark");
// Opt-in profile override for clean-profile testing, then the portable profile.
userDataLocation = resolveUserData(app.getPath("userData"));
if (userDataLocation.dir !== app.getPath("userData")) {
  app.setPath("userData", userDataLocation.dir);
}
if (process.platform === "win32") {
  app.setAppUserModelId("com.waymark.desktop");
}

function backupsDirectory() {
  return path.join(app.getPath("userData"), "backups");
}

function stampNow() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function tmpPathFor(targetPath) {
  tmpCounter += 1;
  return `${targetPath}.${process.pid}-${tmpCounter}.tmp`;
}

function dispatchOpenTarget(value) {
  if (!window || window.isDestroyed()) return;
  window.show();
  if (window.isMinimized()) window.restore();
  window.focus();
  window.webContents.send("url:open", value);
}

/** Send whichever link argv carries: a `waymark:` deep link wins over a bare URL. */
function dispatchOpenArgv(argv) {
  const protocolUrl = extractProtocolUrl(argv);
  if (protocolUrl) {
    dispatchOpenTarget(protocolUrl);
    return;
  }
  const url = extractUrlArg(argv);
  if (url) dispatchOpenTarget(url);
}

function registerProtocolHandler() {
  try {
    if (process.defaultApp && process.argv.length >= 2) {
      // Development: point the protocol at this checkout rather than electron.exe.
      app.setAsDefaultProtocolClient("waymark", process.execPath, [path.resolve(process.argv[1])]);
    } else {
      app.setAsDefaultProtocolClient("waymark");
    }
  } catch (err) {
    logError(`[waymark] protocol registration failed: ${err && err.message}`);
  }
}

/* ---------- Snapshots ---------- */

function writeSnapshotSync(dir, name, value) {
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, name);
  const tmpPath = tmpPathFor(target);
  const fd = fs.openSync(tmpPath, "w");
  try {
    fs.writeFileSync(fd, value, "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.renameSync(tmpPath, target);
  } catch {
    fs.copyFileSync(tmpPath, target);
    try {
      fs.unlinkSync(tmpPath);
    } catch {}
  }
}

/** Delete snapshots the layered retention policy no longer needs. */
async function pruneBackups(dir) {
  try {
    const entries = await fsp.readdir(dir);
    const snapshots = [];
    for (const name of entries) {
      if (!isSnapshotName(name)) continue;
      try {
        const stat = await fsp.stat(path.join(dir, name));
        snapshots.push({ name, mtime: stat.mtimeMs });
      } catch {}
    }
    for (const stale of selectBackupsToDelete(snapshots)) {
      await fsp.unlink(path.join(dir, stale.name)).catch(() => {});
    }
  } catch (err) {
    logError(`[waymark] snapshot pruning failed: ${err && err.message}`);
  }
}

function previousPayload(dataPath) {
  if (latestPersistedPayload !== null) return latestPersistedPayload;
  try {
    return fs.readFileSync(dataPath, "utf8");
  } catch {
    return null;
  }
}

/**
 * If this write would empty the workspace, keep the current file as a
 * quarantine snapshot before it is replaced. A legitimate "clear everything"
 * still succeeds — but the data is recoverable afterwards.
 */
function quarantineBeforeWipe(dataPath, nextValue) {
  const previous = previousPayload(dataPath);
  if (!isDestructiveWipe(previous, nextValue)) return false;
  try {
    const dir = backupsDirectory();
    const name = preWipeFileName(stampNow(), (n) => fs.existsSync(path.join(dir, n)));
    writeSnapshotSync(dir, name, previous);
    logError(`[waymark] quarantined a pre-wipe snapshot: ${name}`);
    void pruneBackups(dir);
    return true;
  } catch (err) {
    logError(`[waymark] pre-wipe snapshot failed: ${err && err.message}`);
    return false;
  }
}

/* ---------- Workspace IO ---------- */

function writeWorkspaceSync(dataPath, value) {
  let tmpPath = null;
  try {
    validateWorkspaceJson(value);
  } catch (err) {
    logError(`[waymark] workspace write rejected (invalid payload): ${err && err.message}`);
    return { ok: false, reason: "invalid-payload" };
  }
  quarantineBeforeWipe(dataPath, value);
  try {
    fs.mkdirSync(path.dirname(dataPath), { recursive: true });
    tmpPath = tmpPathFor(dataPath);
    const fd = fs.openSync(tmpPath, "w");
    try {
      fs.writeFileSync(fd, value, "utf8");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    try {
      fs.renameSync(tmpPath, dataPath);
    } catch {
      fs.copyFileSync(tmpPath, dataPath);
      try {
        fs.unlinkSync(tmpPath);
      } catch {}
    }
    latestPersistedPayload = value;
    // Invalidate any in-flight async write carrying an older payload.
    latestQueuedPayload = value;
    lastWriteAt = new Date().toISOString();
    return { ok: true };
  } catch (err) {
    if (tmpPath) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {}
    }
    logError(`[waymark] workspace write failed: ${err && err.message} ${err && err.code} ${dataPath}`);
    return { ok: false, reason: "io-error" };
  }
}

function queueWorkspaceWrite(dataPath, value) {
  try {
    validateWorkspaceJson(value);
  } catch (err) {
    logError(`[waymark] async workspace write rejected (invalid payload): ${err && err.message}`);
    return Promise.resolve({ ok: false, reason: "invalid-payload" });
  }
  quarantineBeforeWipe(dataPath, value);
  latestQueuedPayload = value;
  writeChain = writeChain.then(async () => {
    // Coalesce intermediate writes if a newer payload arrived while waiting
    if (latestQueuedPayload !== value) return { ok: true, coalesced: true };
    let tmpPath = null;
    try {
      await fsp.mkdir(path.dirname(dataPath), { recursive: true });
      tmpPath = tmpPathFor(dataPath);
      const handle = await fsp.open(tmpPath, "w");
      try {
        await handle.writeFile(value, "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
      // A sync flush (e.g. beforeunload) may have written newer data meanwhile.
      if (latestQueuedPayload !== value) {
        await fsp.unlink(tmpPath).catch(() => {});
        return { ok: true, coalesced: true };
      }
      try {
        await fsp.rename(tmpPath, dataPath);
      } catch {
        await fsp.copyFile(tmpPath, dataPath);
        await fsp.unlink(tmpPath).catch(() => {});
      }
      latestPersistedPayload = value;
      lastWriteAt = new Date().toISOString();
      return { ok: true };
    } catch (err) {
      if (tmpPath) await fsp.unlink(tmpPath).catch(() => {});
      logError(`[waymark] async workspace write failed: ${err && err.message} ${err && err.code} ${dataPath}`);
      return { ok: false, reason: "io-error" };
    }
  });
  return writeChain;
}

function loadWindowState(statePath) {
  try {
    const raw = fs.readFileSync(statePath, "utf8");
    const parsed = JSON.parse(raw);
    const width = Number.isFinite(parsed.width) && parsed.width >= 800 ? parsed.width : 1280;
    const height = Number.isFinite(parsed.height) && parsed.height >= 600 ? parsed.height : 860;
    const x = Number.isFinite(parsed.x) ? parsed.x : undefined;
    const y = Number.isFinite(parsed.y) ? parsed.y : undefined;
    return { width, height, x, y, maximized: Boolean(parsed.maximized) };
  } catch {
    return { width: 1280, height: 860, x: undefined, y: undefined, maximized: false };
  }
}

function saveWindowState(statePath, win) {
  if (!win || win.isDestroyed()) return;
  try {
    const maximized = win.isMaximized();
    const bounds = maximized ? win.getNormalBounds() : win.getBounds();
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify({ ...bounds, maximized }), "utf8");
  } catch {}
}

async function diagnosticsInfo() {
  const userDataDir = app.getPath("userData");
  const dataFile = path.join(userDataDir, "workspace.json");
  let dataSize = null;
  let dataModifiedAt = null;
  let payload = latestPersistedPayload;
  try {
    const stat = await fsp.stat(dataFile);
    dataSize = stat.size;
    dataModifiedAt = stat.mtime.toISOString();
  } catch {}
  if (payload === null) {
    try {
      payload = await fsp.readFile(dataFile, "utf8");
    } catch {}
  }
  const itemCount = payload === null ? null : countWorkspaceItems(payload);

  let snapshots = 0;
  let snapshotBytes = 0;
  let newestSnapshotAt = null;
  try {
    const dir = backupsDirectory();
    for (const name of await fsp.readdir(dir)) {
      if (!isSnapshotName(name)) continue;
      try {
        const stat = await fsp.stat(path.join(dir, name));
        snapshots += 1;
        snapshotBytes += stat.size;
        const iso = stat.mtime.toISOString();
        if (!newestSnapshotAt || iso > newestSnapshotAt) newestSnapshotAt = iso;
      } catch {}
    }
  } catch {}

  return {
    appVersion: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: `${process.platform} ${process.arch}`,
    portable: userDataLocation.portable,
    overridden: userDataLocation.overridden,
    userDataDir,
    dataFile,
    dataSize,
    dataModifiedAt,
    itemCount,
    snapshots,
    snapshotBytes,
    newestSnapshotAt,
    lastWriteAt,
  };
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    if (!window) return;
    window.show();
    if (window.isMinimized()) window.restore();
    window.focus();
    dispatchOpenArgv(argv);
  });

  app.on("before-quit", () => {
    quitting = true;
    try {
      globalShortcut.unregisterAll();
    } catch {}
  });

  app.whenReady().then(() => {
    const userDataDir = app.getPath("userData");
    const dataPath = path.join(userDataDir, "workspace.json");
    const statePath = path.join(userDataDir, "window-state.json");

    registerProtocolHandler();

    ipcMain.on("workspace:read", (event) => {
      if (latestPersistedPayload !== null) {
        event.returnValue = { ok: true, value: latestPersistedPayload };
        return;
      }
      try {
        event.returnValue = { ok: true, value: fs.readFileSync(dataPath, "utf8") };
      } catch (err) {
        if (err && err.code === "ENOENT") {
          // Genuinely no data yet (first run) — distinct from a read failure.
          event.returnValue = { ok: true, value: null };
        } else {
          // EACCES/EBUSY/EPERM etc: the renderer must NOT treat this as
          // "empty workspace" and overwrite the user's file.
          logError(`[waymark] workspace read failed: ${err && err.message} ${err && err.code}`);
          event.returnValue = { ok: false, reason: "io-error" };
        }
      }
    });

    ipcMain.on("workspace:write", (event, value) => {
      event.returnValue = writeWorkspaceSync(dataPath, value);
    });

    ipcMain.handle("workspace:write-async", (_event, value) => {
      return queueWorkspaceWrite(dataPath, value);
    });

    /* ---------- Automatic backups (rolling snapshots) ---------- */
    let backupChain = Promise.resolve(true);

    async function writeBackup(value) {
      const dir = backupsDirectory();
      await fsp.mkdir(dir, { recursive: true });
      const name = backupFileName(stampNow(), (n) => fs.existsSync(path.join(dir, n)));
      const target = path.join(dir, name);
      const tmpPath = tmpPathFor(target);
      const handle = await fsp.open(tmpPath, "w");
      try {
        await handle.writeFile(value, "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
      await fsp.rename(tmpPath, target);
      await pruneBackups(dir);
      return true;
    }

    ipcMain.handle("backup:write", (_event, value) => {
      try {
        validateWorkspaceJson(value);
      } catch (err) {
        logError(`[waymark] backup rejected invalid payload: ${err && err.message}`);
        return { ok: false, reason: "invalid-payload" };
      }
      backupChain = backupChain
        .then(async () => {
          await writeBackup(value);
          return { ok: true };
        })
        .catch((err) => {
          logError(`[waymark] backup write failed: ${err && err.message} ${err && err.code} ${backupsDirectory()}`);
          return { ok: false, reason: "io-error" };
        });
      return backupChain;
    });

    ipcMain.handle("backup:list", async () => {
      try {
        const dir = backupsDirectory();
        const entries = await fsp.readdir(dir);
        const list = [];
        for (const name of entries.filter((f) => isSnapshotName(f)).sort().reverse()) {
          try {
            const stat = await fsp.stat(path.join(dir, name));
            list.push({ name, createdAt: stat.mtime.toISOString(), size: stat.size });
          } catch {}
        }
        return list;
      } catch {
        return [];
      }
    });

    ipcMain.handle("backup:read", async (_event, name) => {
      try {
        if (typeof name !== "string" || !/^workspace-[\w-]+\.json$/.test(name)) return null;
        return await fsp.readFile(path.join(backupsDirectory(), name), "utf8");
      } catch {
        return null;
      }
    });

    /* ---------- Diagnostics ---------- */
    ipcMain.on("diagnostics:log", (_event, message) => {
      if (typeof message !== "string" || message.length === 0) return;
      logError(`[renderer] ${message.slice(0, 8000)}`);
    });

    ipcMain.handle("diagnostics:get", () => diagnosticsInfo());

    ipcMain.handle("diagnostics:open-logs", async () => {
      try {
        return (await shell.openPath(app.getPath("userData"))) === "";
      } catch {
        return false;
      }
    });

    ipcMain.handle("diagnostics:copy", async () => {
      try {
        clipboard.writeText(formatDiagnostics(await diagnosticsInfo()));
        return true;
      } catch (err) {
        logError(`[waymark] diagnostics copy failed: ${err && err.message}`);
        return false;
      }
    });

    /* ---------- BYOK AI (requests leave from the main process) ---------- */
    // Keys live encrypted in ai-keys.json, never in workspace.json — backups
    // and exports must not carry credentials.
    const aiKeysFile = ai.keysPath(userDataDir);

    /**
     * AIError is the expected surface (bad key, rate limit, timeout, bad model):
     * the UI shows it inline. Only real defects belong in the log, otherwise
     * every missing key would look like a crash after a restart.
     */
    const aiFailure = (err) => {
      const message = err && err.message ? err.message : "The AI request failed.";
      if (!(err instanceof ai.AIError)) {
        // Google puts the key in the query string; never let it reach the log.
        logError(`[waymark] ai request failed: ${message.replace(/([?&]key=)[^&\s]+/gi, "$1[redacted]")}`);
      }
      return { ok: false, error: message };
    };

    ipcMain.handle("ai:chat", async (event, payload) => {
      try {
        const providerId = payload && typeof payload.providerId === "string" ? payload.providerId : "";
        const requestId = payload && typeof payload.requestId === "string" ? payload.requestId : "";
        const key = await ai.getKey(aiKeysFile, safeStorage, providerId);
        // Deltas are pushed to the window that asked, keyed by requestId, so a
        // second window or a cancelled request cannot receive another's text.
        const onDelta = requestId
          ? (text) => {
              try {
                if (!event.sender.isDestroyed()) event.sender.send("ai:delta", { requestId, text });
              } catch {}
            }
          : undefined;
        return await ai.chat(payload, key, { onDelta, requestId });
      } catch (err) {
        return aiFailure(err);
      }
    });

    ipcMain.handle("ai:cancel", (_event, requestId) => ai.cancel(requestId));

    ipcMain.handle("ai:models", async (_event, payload) => {
      try {
        const providerId = payload && typeof payload.providerId === "string" ? payload.providerId : "";
        const key = await ai.getKey(aiKeysFile, safeStorage, providerId);
        return await ai.listModels(payload, key);
      } catch (err) {
        return aiFailure(err);
      }
    });

    ipcMain.handle("ai:key-status", () => ai.keyStatus(aiKeysFile));

    ipcMain.handle("ai:key-set", async (_event, providerId, key) => {
      try {
        return await ai.setKey(aiKeysFile, safeStorage, providerId, key);
      } catch (err) {
        logError(`[waymark] ai key save failed: ${err && err.message}`);
        return false;
      }
    });

    ipcMain.handle("ai:key-clear", (_event, providerId) => {
      try {
        return ai.clearKey(aiKeysFile, providerId);
      } catch (err) {
        logError(`[waymark] ai key clear failed: ${err && err.message}`);
        return false;
      }
    });

    /* ---------- Quick capture ---------- */
    ipcMain.handle("quick-capture:show", () => {
      if (!window) return false;
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
      window.webContents.send("quick-capture:open");
      return true;
    });

    const QUICK_CAPTURE_ACCELERATOR = "Control+Shift+W";
    ipcMain.handle("quick-capture:set-enabled", (_event, enabled) => {
      try {
        if (enabled) {
          globalShortcut.unregister(QUICK_CAPTURE_ACCELERATOR);
          return globalShortcut.register(QUICK_CAPTURE_ACCELERATOR, () => {
            if (!window) return;
            if (window.isMinimized()) window.restore();
            window.show();
            window.focus();
            window.webContents.send("quick-capture:open");
          });
        } else {
          globalShortcut.unregister(QUICK_CAPTURE_ACCELERATOR);
          return true;
        }
      } catch {
        return false;
      }
    });

    /* ---------- Clipboard monitor ---------- */
    ipcMain.handle("clipboard-poll:start", () => {
      if (clipboardTimer) return true;
      lastClipboardText = "";
      clipboardTimer = setInterval(() => {
        try {
          const text = clipboard.readText();
          if (!text || text === lastClipboardText) return;
          lastClipboardText = text;
          // Only forward URL-like or short text snippets
          const trimmed = text.trim();
          if (!trimmed || trimmed.length > 2000) return;
          if (window && !window.isDestroyed()) {
            window.webContents.send("clipboard:new-content", trimmed);
          }
        } catch {}
      }, 2000);
      return true;
    });

    ipcMain.handle("clipboard-poll:stop", () => {
      if (clipboardTimer) { clearInterval(clipboardTimer); clipboardTimer = null; }
      lastClipboardText = "";
      return true;
    });

    /* ---------- File dialogs (attachments / import-export) ---------- */
    ipcMain.handle("dialog:open-file", async (event, filters) => {
      try {
        if (!window || event.sender !== window.webContents) return null;
        const result = await dialog.showOpenDialog(window, {
          properties: ["openFile"],
          multiSelections: false,
          filters: filters || [{ name: "Documents", extensions: Object.keys(documentFileTypes).map((ext) => ext.slice(1)) }],
        });
        if (result.canceled || result.filePaths.length === 0) return null;
        const filePath = result.filePaths[0];
        const type = documentFileTypes[path.extname(filePath).toLowerCase()];
        if (!type) return null;
        const stat = await fsp.stat(filePath);
        if (!stat.isFile()) return null;
        return {
          path: filePath,
          name: path.basename(filePath),
          size: stat.size,
          mime: type.mime,
          format: type.format,
        };
      } catch {
        return null;
      }
    });

    ipcMain.handle("file:open-document", async (event, filePath) => {
      try {
        if (
          !window ||
          event.sender !== window.webContents ||
          typeof filePath !== "string" ||
          !path.isAbsolute(filePath) ||
          !documentFileTypes[path.extname(filePath).toLowerCase()]
        ) return false;
        const stat = await fsp.stat(filePath);
        if (!stat.isFile()) return false;
        return (await shell.openPath(filePath)) === "";
      } catch {
        return false;
      }
    });

    ipcMain.handle("file:save-text", async (event, defaultName, filters, text) => {
      try {
        if (
          !window ||
          event.sender !== window.webContents ||
          typeof defaultName !== "string" ||
          typeof text !== "string" ||
          Buffer.byteLength(text, "utf8") > 50 * 1024 * 1024
        ) return "failed";
        const result = await dialog.showSaveDialog(window, {
          defaultPath: path.basename(defaultName),
          filters: filters || [{ name: "Text files", extensions: ["txt"] }],
        });
        if (result.canceled || !result.filePath) return "cancelled";
        await fsp.writeFile(result.filePath, text, "utf8");
        return "saved";
      } catch {
        return "failed";
      }
    });

    const initialState = loadWindowState(statePath);

    // Apply persisted tray/launch-at-login preferences before the first window
    // exists, so a close click in the first frames already behaves correctly.
    let startupSettings = null;
    try {
      const parsedStartup = JSON.parse(fs.readFileSync(dataPath, "utf8"));
      startupSettings = (parsedStartup && parsedStartup.settings) || null;
    } catch {}
    if (startupSettings && typeof startupSettings.closeToTray === "boolean") {
      closeToTray = startupSettings.closeToTray;
    }

    window = new BrowserWindow({
      width: initialState.width,
      height: initialState.height,
      x: initialState.x,
      y: initialState.y,
      minWidth: 800,
      minHeight: 600,
      frame: false,
      show: false,
      backgroundColor: "#f8f5ef",
      icon: path.join(__dirname, "assets", "icon.ico"),
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
      },
    });

    window.loadFile(path.join(__dirname, "..", "dist-electron", "electron.html"));

    window.once("ready-to-show", () => {
      if (initialState.maximized) window.maximize();
      window.show();
      dispatchOpenArgv(process.argv);
    });

    window.on("close", (event) => {
      saveWindowState(statePath, window);
      if (!quitting && closeToTray && tray) {
        event.preventDefault();
        window.hide();
        // Make the hide-to-tray action obvious: without this the close button
        // appears to do nothing because the window just disappears silently.
        try {
          tray.displayBalloon({
            title: "Waymark is still running",
            content:
              "Minimized to the tray. Double-click the tray icon to reopen, or right-click and choose Quit.",
            iconType: "info",
          });
        } catch {}
      }
    });

    for (const name of ["maximize", "unmaximize"]) {
      window.on(name, () => {
        if (window && !window.isDestroyed()) {
          window.webContents.send("window:maximized", window.isMaximized());
        }
      });
    }

    // A renderer that dies is invisible in the main-process log without this.
    window.webContents.on("render-process-gone", (_event, details) => {
      logError(`[waymark] renderer gone: ${details && details.reason} (exit ${details && details.exitCode})`);
    });
    window.on("unresponsive", () => {
      logError("[waymark] window unresponsive");
    });

    const external = (url) => {
      try {
        const parsed = new URL(url);
        if (["https:", "http:", "mailto:"].includes(parsed.protocol)) {
          void shell.openExternal(parsed.toString());
        }
      } catch {}
    };

    window.webContents.setWindowOpenHandler(({ url }) => {
      external(url);
      return { action: "deny" };
    });

    window.webContents.on("will-navigate", (event, url) => {
      if (url.split("#")[0] !== window.webContents.getURL().split("#")[0]) {
        event.preventDefault();
        external(url);
      }
    });

    ipcMain.on("window:minimize", () => window?.minimize());
    ipcMain.on("window:maximize", () => {
      if (!window) return;
      if (window.isMaximized()) window.unmaximize();
      else window.maximize();
    });
    ipcMain.on("window:close", () => window?.close());
    ipcMain.handle("window:is-maximized", () => Boolean(window?.isMaximized()));
    ipcMain.on("external:open", (_event, url) => external(url));

    ipcMain.on("notification:show", (_event, title, body) => {
      if (typeof title === "string" && typeof body === "string" && Notification.isSupported()) {
        const n = new Notification({
          title: title.slice(0, 200),
          body: body.slice(0, 2000),
          icon: path.join(__dirname, "assets", "icon-256.png"),
        });
        n.on("click", () => {
          window?.show();
          window?.focus();
        });
        n.show();
      }
    });

    ipcMain.on("settings:tray", (_event, enabled) => {
      closeToTray = Boolean(enabled);
    });

    ipcMain.on("settings:login", (_event, enabled) => {
      setLoginItem(Boolean(enabled));
    });

    function setLoginItem(enabled) {
      if (process.platform !== "win32") return;
      try {
        // Always pass the current execPath: a portable .exe that moved drives
        // would otherwise keep a stale (or missing) OS login entry.
        app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath });
      } catch (err) {
        logError(`[waymark] setLoginItemSettings failed: ${err && err.message}`);
      }
    }

    // Day-1 reconciliation: correct a stale/missing OS login entry left behind
    // when the executable moved, without waiting for the user to re-toggle it.
    if (startupSettings && typeof startupSettings.launchAtLogin === "boolean") {
      try {
        if (app.getLoginItemSettings().openAtLogin !== startupSettings.launchAtLogin) {
          setLoginItem(startupSettings.launchAtLogin);
        }
      } catch (err) {
        logError(`[waymark] startup login-item reconcile failed: ${err && err.message}`);
      }
    }

    try {
      const trayIconPath =
        process.platform === "win32"
          ? path.join(__dirname, "assets", "icon.ico")
          : path.join(__dirname, "assets", "tray.png");
      tray = new Tray(nativeImage.createFromPath(trayIconPath));
      tray.setToolTip("Waymark");
      tray.setContextMenu(
        Menu.buildFromTemplate([
          {
            label: "Open Waymark",
            click: () => {
              window?.show();
              window?.focus();
            },
          },
          {
            label: "Quick capture",
            click: () => {
              window?.show();
              window?.focus();
              window?.webContents.send("quick-capture:open");
            },
          },
          { type: "separator" },
          {
            label: "Quit",
            click: () => {
              quitting = true;
              app.quit();
            },
          },
        ]),
      );
      tray.on("click", () => {
        window?.show();
        window?.focus();
      });
      tray.on("double-click", () => {
        window?.show();
        window?.focus();
      });
    } catch {
      closeToTray = false;
    }
  });

  app.on("window-all-closed", () => app.quit());
}
