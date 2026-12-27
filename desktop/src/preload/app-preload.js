"use strict";
// Preload for the Workforce window (sandboxed, context-isolated). Exposes exactly:
//   window.workforceDesktop = { version, platform, getSetupToken(): Promise<string|null> }
// getSetupToken returns the one-time local setup token (<WORKFORCE_DATA_DIR>/setup-token)
// while it exists; the main process only answers this window, on the local app origin.
const { contextBridge, ipcRenderer } = require("electron");

const info = ipcRenderer.sendSync("workforce:info") ?? {};

contextBridge.exposeInMainWorld(
  "workforceDesktop",
  Object.freeze({
    version: String(info.version ?? ""),
    platform: String(info.platform ?? ""),
    getSetupToken: () => ipcRenderer.invoke("workforce:get-setup-token").then((t) => (typeof t === "string" ? t : null)),
  }),
);
