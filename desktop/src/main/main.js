"use strict";
// Workforce desktop shell. Electron only supervises the bundled runtime (OpenClaw
// Gateway + Workforce server, both on loopback, both run by the bundled Node.js) and
// shows the local app in a sandboxed window.
const fs = require("node:fs");
const path = require("node:path");
const { app, BrowserWindow, ipcMain, shell } = require("electron");
const { runtimePaths, statePaths } = require("./paths");
const { DesktopRuntime } = require("./runtime");
const { installSecurityHandlers, isAppUrl, setAppOrigin } = require("./security");

// Test/dev overrides must be applied before anything touches userData.
if (process.env.WORKFORCE_DESKTOP_USER_DATA) {
  app.setPath("userData", path.resolve(process.env.WORKFORCE_DESKTOP_USER_DATA));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  main();
}

function main() {
  const runtime = new DesktopRuntime({
    runtime: runtimePaths({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath }),
    state: statePaths(app.getPath("userData")),
    overrides: { gatewayPort: process.env.WORKFORCE_DESKTOP_GATEWAY_PORT, appPort: process.env.WORKFORCE_DESKTOP_APP_PORT },
  });
  const devTools = !app.isPackaged || process.env.WORKFORCE_DESKTOP_DEVTOOLS === "1";
  /** @type {BrowserWindow|null} */ let splash = null;
  /** @type {BrowserWindow|null} */ let mainWindow = null;
  let appUrl = null;
  let lastStatus = null;
  let quitting = false;
  let stopped = false;

  const webPreferences = (preload) => ({
    preload,
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    spellcheck: false,
    devTools,
  });

  function sendStatus(status) {
    lastStatus = status;
    if (splash && !splash.isDestroyed()) splash.webContents.send("splash:status", status);
  }

  function showSplash() {
    if (splash && !splash.isDestroyed()) return splash.show();
    splash = new BrowserWindow({
      width: 520,
      height: 360,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      title: "Workforce",
      backgroundColor: "#f6f5f2",
      show: false,
      webPreferences: webPreferences(path.join(__dirname, "..", "preload", "splash-preload.js")),
    });
    splash.on("closed", () => (splash = null));
    splash.once("ready-to-show", () => splash?.show());
    splash.webContents.once("did-finish-load", () => lastStatus && sendStatus(lastStatus));
    void splash.loadFile(path.join(__dirname, "..", "splash", "splash.html"));
  }

  function showMainWindow() {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      return mainWindow.show();
    }
    mainWindow = new BrowserWindow({
      width: 1280,
      height: 860,
      minWidth: 900,
      minHeight: 600,
      title: "Workforce",
      backgroundColor: "#f6f5f2",
      show: false,
      webPreferences: webPreferences(path.join(__dirname, "..", "preload", "app-preload.js")),
    });
    mainWindow.on("closed", () => (mainWindow = null));
    mainWindow.once("ready-to-show", () => {
      mainWindow?.show();
      if (splash && !splash.isDestroyed()) splash.close();
    });
    void mainWindow.loadURL(appUrl);
  }

  async function boot() {
    showSplash();
    try {
      const r = await runtime.start();
      appUrl = r.appUrl;
      setAppOrigin(new URL(appUrl).origin);
      showMainWindow();
    } catch (e) {
      sendStatus({ step: "error", message: e.message, logs: runtime.state.logsDir });
      await runtime.stop();
    }
  }

  // IPC: everything is checked against the calling frame.
  ipcMain.on("workforce:info", (event) => {
    event.returnValue = { version: app.getVersion(), platform: process.platform };
  });
  ipcMain.handle("workforce:get-setup-token", (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents || !isAppUrl(event.senderFrame?.url ?? "")) return null;
    try {
      const token = fs.readFileSync(runtime.state.setupTokenFile, "utf8").trim();
      if (!/^[A-Za-z0-9_-]{10,200}$/.test(token)) return null;
      runtime.redactor.addSecret(token);
      return token;
    } catch {
      return null; // already used (deleted after setup) or not created yet
    }
  });
  const fromSplash = (event) => splash !== null && event.sender === splash.webContents;
  ipcMain.on("splash:retry", (event) => {
    if (!fromSplash(event)) return;
    runtime.stopping = false;
    void boot();
  });
  ipcMain.on("splash:quit", (event) => fromSplash(event) && app.quit());
  ipcMain.on("splash:open-logs", (event) => fromSplash(event) && void shell.openPath(runtime.state.logsDir));

  runtime.on("status", sendStatus);
  runtime.on("app-restarted", () => mainWindow?.webContents.reload());
  runtime.on("fatal", ({ what, logs }) => {
    if (quitting) return;
    sendStatus({ step: "error", message: `${what} stopped repeatedly and was not restarted again. See the logs, then quit and reopen Workforce.`, logs });
    showSplash();
  });

  app.on("second-instance", () => (appUrl ? showMainWindow() : showSplash()));
  app.on("activate", () => (appUrl ? showMainWindow() : showSplash()));
  app.on("window-all-closed", () => {
    // macOS convention: keep running (the Gateway keeps running scheduled jobs); reopen from the Dock.
    if (process.platform !== "darwin") app.quit();
  });
  app.on("before-quit", (event) => {
    quitting = true;
    if (stopped) return;
    event.preventDefault();
    runtime
      .stop()
      .catch(() => {})
      .finally(() => {
        stopped = true;
        app.quit();
      });
  });
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => app.quit());

  app.whenReady().then(() => {
    installSecurityHandlers();
    void boot();
  });
}
