const { contextBridge, ipcRenderer } = require("electron");

const listen = (channel, cb) => {
  const listener = (_event, value) => cb(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld("waymark", {
  isElectron: true,
  platform: process.platform,
  minimize: () => ipcRenderer.send("window:minimize"),
  maximizeToggle: () => ipcRenderer.send("window:maximize"),
  close: () => ipcRenderer.send("window:close"),
  isMaximized: () => ipcRenderer.invoke("window:is-maximized"),
  onMaximizedChange: (cb) => listen("window:maximized", cb),
  notify: (title, body) => ipcRenderer.send("notification:show", title, body),
  openExternal: (url) => ipcRenderer.send("external:open", url),
  setCloseToTray: (enabled) => ipcRenderer.send("settings:tray", enabled),
  setLaunchAtLogin: (enabled) => ipcRenderer.send("settings:login", enabled),
  onOpenUrl: (cb) => listen("url:open", cb),
  pickFile: (filters) => ipcRenderer.invoke("dialog:open-file", filters),
  openDocument: (filePath) => ipcRenderer.invoke("file:open-document", filePath),
  saveTextFile: (defaultName, text, filters) =>
    ipcRenderer.invoke("file:save-text", defaultName, filters, text),
  readWorkspace: () => ipcRenderer.sendSync("workspace:read"),
  writeWorkspace: (value) => ipcRenderer.sendSync("workspace:write", value),
  writeWorkspaceAsync: (value) => ipcRenderer.invoke("workspace:write-async", value),
  writeBackup: (value) => ipcRenderer.invoke("backup:write", value),
  listBackups: () => ipcRenderer.invoke("backup:list"),
  readBackup: (name) => ipcRenderer.invoke("backup:read", name),
  showQuickCapture: () => ipcRenderer.invoke("quick-capture:show"),
  setQuickCaptureEnabled: (enabled) => ipcRenderer.invoke("quick-capture:set-enabled", enabled),
  onQuickCapture: (cb) => listen("quick-capture:open", cb),
  startClipboardPoll: () => ipcRenderer.invoke("clipboard-poll:start"),
  stopClipboardPoll: () => ipcRenderer.invoke("clipboard-poll:stop"),
  onClipboardContent: (cb) => listen("clipboard:new-content", cb),
  logError: (message) => ipcRenderer.send("diagnostics:log", message),
  getDiagnostics: () => ipcRenderer.invoke("diagnostics:get"),
  aiChat: (request) => ipcRenderer.invoke("ai:chat", request),
  aiCancel: (requestId) => ipcRenderer.invoke("ai:cancel", requestId),
  aiModels: (request) => ipcRenderer.invoke("ai:models", request),
  onAiDelta: (cb) => listen("ai:delta", cb),
  aiKeyStatus: () => ipcRenderer.invoke("ai:key-status"),
  aiSetKey: (providerId, key) => ipcRenderer.invoke("ai:key-set", providerId, key),
  aiClearKey: (providerId) => ipcRenderer.invoke("ai:key-clear", providerId),
  openLogsFolder: () => ipcRenderer.invoke("diagnostics:open-logs"),
  copyDiagnostics: () => ipcRenderer.invoke("diagnostics:copy"),
});
