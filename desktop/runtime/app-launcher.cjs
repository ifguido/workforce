"use strict";
// Runs the Workforce Next.js standalone server (server.js) under a stdin lifeline:
// the desktop shell keeps this process's stdin open as a pipe, so if the shell exits
// for any reason (quit, crash, SIGKILL) the pipe closes and the server exits too,
// instead of lingering on its loopback port. Mirrors OPENCLAW_GATEWAY_HOST_LIFELINE=stdin.
//
// Usage: node app-launcher.cjs <standalone-dir>
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const dir = process.argv[2];
if (!dir) {
  console.error("usage: app-launcher.cjs <standalone-dir>");
  process.exit(2);
}

let closing = false;
function hostGone(reason) {
  if (closing) return;
  closing = true;
  console.log(`[launcher] desktop host gone (${reason}); shutting down`);
  // Let Next.js run its own SIGTERM handling, with a hard deadline.
  setTimeout(() => process.exit(0), 5_000).unref();
  process.kill(process.pid, "SIGTERM");
}
process.stdin.on("end", () => hostGone("stdin closed"));
process.stdin.on("close", () => hostGone("stdin closed"));
process.stdin.on("error", () => hostGone("stdin error"));
process.stdin.resume();

process.chdir(dir); // migrations are resolved from <cwd>/migrations (src/server/db/index.ts)
import(pathToFileURL(path.join(dir, "server.js")).href).catch((e) => {
  console.error(`[launcher] failed to start server.js: ${e && e.stack ? e.stack : e}`);
  process.exit(1);
});
