"use strict";
// Renderer hardening applied to every webContents:
//  - no <webview>, no new windows (http/https links open in the default browser),
//  - navigation is pinned to the local app origin (or blocked entirely for the splash),
//  - every permission is denied except clipboard writes from the app origin.
const { app, session, shell } = require("electron");

let appOrigin = null;

function setAppOrigin(origin) {
  appOrigin = origin;
}

function isAppUrl(url) {
  try {
    return appOrigin !== null && new URL(url).origin === appOrigin;
  } catch {
    return false;
  }
}

function openExternalIfWeb(url) {
  try {
    const u = new URL(url);
    if (u.protocol === "http:" || u.protocol === "https:") void shell.openExternal(u.toString());
  } catch {
    /* not a URL: ignore */
  }
}

function guardNavigation(event, url) {
  if (isAppUrl(url)) return;
  event.preventDefault();
  openExternalIfWeb(url);
}

function installSecurityHandlers() {
  app.on("web-contents-created", (_e, contents) => {
    contents.on("will-attach-webview", (e) => e.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      if (!isAppUrl(url)) openExternalIfWeb(url);
      return { action: "deny" };
    });
    contents.on("will-navigate", guardNavigation);
    contents.on("will-redirect", guardNavigation);
    contents.on("will-frame-navigate", (e) => {
      if (!isAppUrl(e.url)) e.preventDefault();
    });
  });

  const ses = session.defaultSession;
  const allowed = (wc, permission, requestingOrigin) =>
    permission === "clipboard-sanitized-write" && isAppUrl(requestingOrigin ?? wc?.getURL() ?? "");
  ses.setPermissionRequestHandler((wc, permission, callback, details) => callback(allowed(wc, permission, details?.requestingUrl)));
  ses.setPermissionCheckHandler((wc, permission, requestingOrigin) => allowed(wc, permission, requestingOrigin));
}

module.exports = { installSecurityHandlers, setAppOrigin, isAppUrl };
