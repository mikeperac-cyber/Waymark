const { app, BrowserWindow, ipcMain, shell, Notification, Tray, Menu, nativeImage, globalShortcut, dialog, clipboard } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const fsp = require("node:fs/promises");

// Bounded diagnostic log: stderr plus a file under userData (no console is
// attached when the packaged portable .exe is launched from a shortcut).
function logError(message) {
  console.error(message);
  try {
    const logPath = path.join(app.getPath("userData"), "waymark.log");
    try {
      if (fs.existsSync(logPath) && fs.statSync(logPath).size > 512 * 1024) fs.truncateSync(logPath, 0);
    } catch {}
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${message}\n`, "utf8");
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
// Opt-in profile override for clean-profile testing and portable use.
if (process.env.WAYMARK_USER_DATA) {
  app.setPath("userData", process.env.WAYMARK_USER_DATA);
}
if (process.platform === "win32") {
  app.setAppUserModelId("com.waymark.desktop");
}

function extractUrlArg(argv) {
  for (const arg of argv.slice(1)) {
    if (/^https?:\/\/\S+/i.test(arg)) return arg;
  }
  return null;
}

function tmpPathFor(targetPath) {
  tmpCounter += 1;
  return `${targetPath}.${process.pid}-${tmpCounter}.tmp`;
}

function validateWorkspaceJson(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 50 * 1024 * 1024) {
    throw new Error("Invalid workspace payload");
  }
  const parsed = JSON.parse(value);
  const data = parsed && typeof parsed === "object" && parsed.data ? parsed.data : parsed;
  if (!data || typeof data !== "object") throw new Error("Invalid workspace payload");
  for (const key of ["links", "tools", "tasks", "notes", "reminders", "docs"]) {
    if (!Array.isArray(data[key])) throw new Error("Invalid workspace payload");
  }
}

function writeWorkspaceSync(dataPath, value) {
  let tmpPath = null;
  try {
    validateWorkspaceJson(value);
  } catch (err) {
    logError(`[waymark] workspace write rejected (invalid payload): ${err && err.message}`);
    return { ok: false, reason: "invalid-payload" };
  }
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

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    if (!window) return;
    window.show();
    if (window.isMinimized()) window.restore();
    window.focus();
    const url = extractUrlArg(argv);
    if (url) window.webContents.send("url:open", url);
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
    const backupsDir = path.join(userDataDir, "backups");
    const BACKUP_KEEP = 10;
    let backupChain = Promise.resolve(true);

    async function writeBackup(value) {
      await fsp.mkdir(backupsDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      let backupPath = path.join(backupsDir, `workspace-${stamp}.json`);
      let suffix = 1;
      while (fs.existsSync(backupPath)) {
        backupPath = path.join(backupsDir, `workspace-${stamp}-${suffix++}.json`);
      }
      const tmpPath = tmpPathFor(backupPath);
      const handle = await fsp.open(tmpPath, "w");
      try {
        await handle.writeFile(value, "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
      await fsp.rename(tmpPath, backupPath);
      const entries = await fsp.readdir(backupsDir);
      const snapshots = [];
      for (const name of entries) {
        if (!name.startsWith("workspace-") || !name.endsWith(".json")) continue;
        try {
          const stat = await fsp.stat(path.join(backupsDir, name));
          snapshots.push({ name, mtime: stat.mtimeMs });
        } catch {}
      }
      snapshots.sort((a, b) => a.mtime - b.mtime);
      while (snapshots.length > BACKUP_KEEP) {
        const oldest = snapshots.shift();
        if (oldest) await fsp.unlink(path.join(backupsDir, oldest.name)).catch(() => {});
      }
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
        .then(async (v) => {
          await writeBackup(value);
          return { ok: true };
        })
        .catch((err) => {
          logError(`[waymark] backup write failed: ${err && err.message} ${err && err.code} ${backupsDir}`);
          return { ok: false, reason: "io-error" };
        });
      return backupChain;
    });

    ipcMain.handle("backup:list", async () => {
      try {
        const entries = await fsp.readdir(backupsDir);
        const list = [];
        for (const name of entries.filter((f) => f.startsWith("workspace-") && f.endsWith(".json")).sort().reverse()) {
          try {
            const stat = await fsp.stat(path.join(backupsDir, name));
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
        return await fsp.readFile(path.join(backupsDir, name), "utf8");
      } catch {
        return null;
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
      const startupUrl = extractUrlArg(process.argv);
      if (startupUrl) window.webContents.send("url:open", startupUrl);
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
