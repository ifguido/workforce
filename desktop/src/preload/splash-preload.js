"use strict";
// Preload for the native status window shown while the local stack starts.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld(
  "workforceSplash",
  Object.freeze({
    onStatus: (cb) => {
      ipcRenderer.on("splash:status", (_e, status) => cb(status));
    },
    retry: () => ipcRenderer.send("splash:retry"),
    quit: () => ipcRenderer.send("splash:quit"),
    openLogs: () => ipcRenderer.send("splash:open-logs"),
  }),
);
