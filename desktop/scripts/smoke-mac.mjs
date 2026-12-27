#!/usr/bin/env node
// End-to-end smoke test of the PACKAGED macOS app, with an isolated userData and the
// fixed test ports (Gateway 38789, app 3100). No provider, no credentials, no model calls.
//
//   node scripts/smoke-mac.mjs --app <Workforce.app> --work <empty dir> [--json <report.json>]
//
// Run 1 (fresh): launch, wait for ready, check listeners (loopback only), /login, the
//   preload bridge (window.workforceDesktop via CDP), setup with the one-time token,
//   /api/health (online, no model), pairing outcome, logs without secrets, ~/.openclaw
//   untouched, bundle unmodified; then quit (SIGTERM) and check every child is gone.
// Run 2 (existing data): launch, kill the Workforce server to prove a supervised restart,
//   then SIGKILL the shell and check the lifelines take both children down.
// Secrets (Gateway token, setup token, password) are read from files and never printed.
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { app: { type: "string" }, work: { type: "string" }, json: { type: "string" } } });
if (!values.app || !values.work) {
  console.error("usage: smoke-mac.mjs --app <Workforce.app> --work <dir> [--json <file>]");
  process.exit(2);
}
const APP = path.resolve(values.app);
const WORK = path.resolve(values.work);
const USER_DATA = path.join(WORK, "userData");
const GW_PORT = 38789;
const APP_PORT = 3100;
const CDP_PORT = 39229;
const BASE = `http://127.0.0.1:${APP_PORT}`;
const exe = path.join(APP, "Contents", "MacOS", "Workforce");
const report = { app: APP, userData: USER_DATA, checks: [] };
let failed = 0;

function check(name, ok, detail = "") {
  report.checks.push({ name, ok: Boolean(ok), detail });
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  -- ${detail}` : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const listeners = (port) => {
  const r = spawnSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-F", "pn"], { encoding: "utf8" });
  const out = [];
  let pid = null;
  for (const l of r.stdout.split("\n")) {
    if (l.startsWith("p")) pid = Number(l.slice(1));
    if (l.startsWith("n")) out.push({ pid, addr: l.slice(1) });
  }
  return out;
};
const childrenOf = (ppid) =>
  spawnSync("pgrep", ["-P", String(ppid)], { encoding: "utf8" }).stdout.split("\n").filter(Boolean).map(Number);
const descendants = (pid) => {
  const all = [];
  for (const c of childrenOf(pid)) all.push(c, ...descendants(c));
  return all;
};
const mainLog = () => {
  try {
    return fs.readFileSync(path.join(USER_DATA, "logs", "main.log"), "utf8");
  } catch {
    return "";
  }
};
async function waitFor(fn, timeoutMs, stepMs = 500) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(stepMs);
  }
}
const mtime = (p) => {
  try {
    return fs.statSync(p).mtimeMs;
  } catch {
    return null;
  }
};

const shells = new Set();
function launch(tag) {
  const out = fs.openSync(path.join(WORK, `electron-${tag}.log`), "a");
  const env = { ...process.env, WORKFORCE_DESKTOP_USER_DATA: USER_DATA, WORKFORCE_DESKTOP_GATEWAY_PORT: String(GW_PORT), WORKFORCE_DESKTOP_APP_PORT: String(APP_PORT) };
  const child = spawn(exe, [`--remote-debugging-port=${CDP_PORT}`], { env, stdio: ["ignore", out, out], detached: false });
  shells.add(child);
  return child;
}

async function waitReady(startOffset) {
  return waitFor(() => {
    const log = mainLog().slice(startOffset);
    if (/\[status\] ready: Ready/.test(log)) return "ready";
    const m = log.match(/\[status\] error: (.*)/);
    return m ? `error: ${m[1]}` : null;
  }, 240_000);
}

/** Evaluates an expression in the app window through the Chrome DevTools Protocol. */
async function cdpEval(expression) {
  const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
  const page = targets.find((t) => t.type === "page" && t.url.startsWith(BASE));
  if (!page) throw new Error(`no app page among CDP targets: ${targets.map((t) => t.url).join(", ")}`);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  const result = await new Promise((res, rej) => {
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id === 1) (msg.error ? rej(new Error(msg.error.message)) : res(msg.result.result.value));
    };
    ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  ws.close();
  return { result, url: page.url };
}

async function run1() {
  console.log("== run 1: fresh install");
  const home = os.homedir();
  const personal = path.join(home, ".openclaw");
  const personalBefore = mtime(personal);
  const verifyBefore = spawnSync("codesign", ["--verify", "--deep", "--strict", APP], { encoding: "utf8" });
  check("bundle signature verifies before launch (ad-hoc)", verifyBefore.status === 0, verifyBefore.stderr.trim());

  const t0 = Date.now();
  const shell = launch("run1");
  const state = await waitReady(0);
  check("app reached ready", state === "ready", `${state} after ${Math.round((Date.now() - t0) / 1000)} s`);
  if (state !== "ready") return { shell };

  // Listeners: Gateway on loopback 38789 only, app on 127.0.0.1:3100 only.
  const gw = listeners(GW_PORT);
  const gwPid = gw[0]?.pid;
  const gwAll = spawnSync("lsof", ["-nP", "-a", "-p", String(gwPid), "-iTCP", "-sTCP:LISTEN", "-F", "n"], { encoding: "utf8" }).stdout.split("\n").filter((l) => l.startsWith("n")).map((l) => l.slice(1));
  check("gateway listens only on loopback :38789", gwAll.length > 0 && gwAll.every((a) => a === `127.0.0.1:${GW_PORT}` || a === `[::1]:${GW_PORT}`), gwAll.join(", "));
  const appL = listeners(APP_PORT).map((l) => l.addr);
  check("workforce listens only on 127.0.0.1:3100", appL.length === 1 && appL[0] === `127.0.0.1:${APP_PORT}`, appL.join(", "));
  const tree = descendants(shell.pid);
  check("gateway and server are children of the shell", tree.includes(gwPid) && tree.includes(listeners(APP_PORT)[0]?.pid), `shell ${shell.pid} -> ${tree.join(", ")}`);
  // Every TCP listener of the whole process tree (shell, Gateway and its workers, server).
  const treeListeners = [shell.pid, ...tree].flatMap((pid) =>
    spawnSync("lsof", ["-nP", "-a", "-p", String(pid), "-iTCP", "-sTCP:LISTEN", "-F", "n"], { encoding: "utf8" }).stdout.split("\n").filter((l) => l.startsWith("n")).map((l) => l.slice(1)),
  );
  const allowed = new Set([`127.0.0.1:${GW_PORT}`, `[::1]:${GW_PORT}`, `127.0.0.1:${APP_PORT}`, `127.0.0.1:${CDP_PORT}`]);
  check("no other TCP listener anywhere in the process tree", treeListeners.every((a) => allowed.has(a)), [...new Set(treeListeners)].join(", "));
  report.processTree = { shell: shell.pid, gateway: gwPid, app: listeners(APP_PORT)[0]?.pid, descendants: tree };

  const health = await fetch(`http://127.0.0.1:${GW_PORT}/startupz`).then((r) => r.json()).catch((e) => ({ error: String(e) }));
  check("gateway /startupz started", health.status === "started", `version ${health.version}`);

  const login1 = await fetch(`${BASE}/login`, { redirect: "manual" });
  check("GET /login before setup -> 307 /setup", login1.status === 307 && /\/setup$/.test(login1.headers.get("location") ?? ""), `${login1.status} ${login1.headers.get("location")}`);
  // fetch() silently replaces a custom Host header, so use node:http for this one.
  const forged = await new Promise((res) => {
    http.get({ host: "127.0.0.1", port: APP_PORT, path: "/login", headers: { host: `evil.example:${APP_PORT}` } }, (r) => {
      r.resume();
      res(r.statusCode);
    }).on("error", () => res(null));
  });
  check("forged Host header rejected (421)", forged === 421, String(forged));

  // The window has loaded /login -> /setup by now, which created the setup token.
  const tokenFile = path.join(USER_DATA, "app", "setup-token");
  await waitFor(() => fs.existsSync(tokenFile), 30_000);
  const setupToken = fs.readFileSync(tokenFile, "utf8").trim();
  const bridge = await cdpEval(`(async () => { const d = window.workforceDesktop; const t = await d.getSetupToken();
    return { type: typeof d, keys: Object.keys(d).sort(), frozen: Object.isFrozen(d), version: d.version, platform: d.platform,
      tokenSha: t ? await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)).then(b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("")) : null,
      node: typeof require, process: typeof process }; })()`);
  const want = crypto.createHash("sha256").update(setupToken).digest("hex");
  check("window loaded the local app", bridge.url.startsWith(BASE), bridge.url);
  check("preload exposes workforceDesktop {version, platform, getSetupToken}", bridge.result.type === "object" && bridge.result.keys.join() === "getSetupToken,platform,version" && bridge.result.frozen, JSON.stringify({ keys: bridge.result.keys, version: bridge.result.version, platform: bridge.result.platform }));
  check("getSetupToken() returns the setup-token file content", bridge.result.tokenSha === want, "compared by SHA-256");
  check("renderer has no Node.js (require/process undefined)", bridge.result.node === "undefined" && bridge.result.process === "undefined");

  // First-time setup with the one-time token, exactly as the setup page would.
  const password = `smoke-${crypto.randomBytes(12).toString("hex")}`;
  const setup = await fetch(`${BASE}/api/auth/setup`, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ setupToken, password }) });
  const cookie = (setup.headers.get("set-cookie") ?? "").split(";")[0];
  check("POST /api/auth/setup -> 201", setup.status === 201, String(setup.status));
  const login2 = await fetch(`${BASE}/login`, { redirect: "manual" });
  check("GET /login after setup -> 200", login2.status === 200, String(login2.status));
  const afterBridge = await cdpEval("window.workforceDesktop.getSetupToken()");
  check("getSetupToken() -> null once the token is used", afterBridge.result === null, String(afterBridge.result));

  // Health: the first authenticated request makes the server connect (and pair) to the Gateway.
  const rt = await waitFor(async () => {
    const h = await fetch(`${BASE}/api/health`, { headers: { cookie } }).then((r) => r.json()).catch(() => null);
    return h?.runtime?.connectionState === "online" ? h.runtime : null;
  }, 60_000, 2_000);
  report.health = rt && { connectionState: rt.connectionState, connected: rt.connected, gatewayVersion: rt.gatewayVersion, protocolVersion: rt.protocolVersion, modelReady: rt.modelReady, providerMode: rt.providerMode, scopes: rt.scopes, supportedMethods: rt.supportedMethods, deviceIdPrefix: rt.deviceIdPrefix };
  check("runtime health reaches online", rt?.connectionState === "online", JSON.stringify(report.health));
  check("no provider configured: modelReady false (connect-a-provider state)", rt?.modelReady === false, `providerMode ${rt?.providerMode}`);

  const pairing = await waitFor(() => mainLog().match(/\[pairing\] (approved|paired|not-required|refused)(?::? )?(.*)/), 200_000, 2_000);
  report.pairing = pairing ? `${pairing[1]} ${pairing[2]}` : null;
  check("pairing watcher finished (approved / paired / not-required)", pairing && pairing[1] !== "refused", report.pairing ?? "no outcome");

  // Secrets never in logs.
  const gwToken = fs.readFileSync(path.join(USER_DATA, "secrets", "gateway-token"), "utf8").trim();
  const logFiles = [...fs.readdirSync(path.join(USER_DATA, "logs")).map((f) => path.join(USER_DATA, "logs", f)), path.join(WORK, "electron-run1.log")];
  const ocLogs = path.join(USER_DATA, "openclaw", "state", "logs");
  if (fs.existsSync(ocLogs)) for (const f of fs.readdirSync(ocLogs, { recursive: true })) if (fs.statSync(path.join(ocLogs, f)).isFile()) logFiles.push(path.join(ocLogs, f));
  const leaks = logFiles.filter((f) => {
    const s = fs.readFileSync(f, "utf8");
    return s.includes(gwToken) || s.includes(setupToken) || s.includes(password);
  });
  check("no token/password in any log", leaks.length === 0, `${logFiles.length} files scanned${leaks.length ? `; leaks in ${leaks.join(", ")}` : ""}`);
  const tokenMode = fs.statSync(path.join(USER_DATA, "secrets", "gateway-token")).mode & 0o777;
  check("gateway token file is 0600", tokenMode === 0o600, tokenMode.toString(8));
  const cfg = fs.readFileSync(path.join(USER_DATA, "openclaw", "state", "openclaw.json"), "utf8");
  check("openclaw.json holds an env SecretRef, not the token", !cfg.includes(gwToken) && /"OPENCLAW_GATEWAY_TOKEN"/.test(cfg));

  // Quit like the user would (the shell turns SIGTERM into app.quit()).
  const kids = [gwPid, listeners(APP_PORT)[0]?.pid, ...descendants(shell.pid)].filter(Boolean);
  const tq = Date.now();
  shell.kill("SIGTERM");
  const gone = await waitFor(() => !alive(shell.pid) && kids.every((p) => !alive(p)), 40_000, 250);
  check("quit stops the shell and every child", gone, `${kids.length} child processes, ${Date.now() - tq} ms; left: ${kids.filter(alive).join(", ")}`);
  check("ports 38789 and 3100 are free after quit", listeners(GW_PORT).length === 0 && listeners(APP_PORT).length === 0);
  check("~/.openclaw not modified (mtime)", mtime(personal) === personalBefore, personalBefore === null ? "absent" : `mtime ${personalBefore} unchanged`);
  const verifyAfter = spawnSync("codesign", ["--verify", "--deep", "--strict", APP], { encoding: "utf8" });
  check("bundle unmodified after run (codesign --verify --deep --strict)", verifyAfter.status === 0, verifyAfter.stderr.trim());
  return { shell };
}

async function run2() {
  console.log("== run 2: existing data, crash handling");
  const offset = mainLog().length;
  const t0 = Date.now();
  const shell = launch("run2");
  const state = await waitReady(offset);
  check("second launch reached ready (no onboarding)", state === "ready" && !/onboard:/.test(mainLog().slice(offset)), `${state} after ${Math.round((Date.now() - t0) / 1000)} s`);
  if (state !== "ready") return shell.kill("SIGKILL");

  const appPid = listeners(APP_PORT)[0]?.pid;
  process.kill(appPid, "SIGKILL");
  const back = await waitFor(async () => {
    const pid = listeners(APP_PORT)[0]?.pid;
    if (!pid || pid === appPid) return null;
    const r = await fetch(`${BASE}/login`, { redirect: "manual" }).catch(() => null);
    return r && r.status < 500 ? pid : null;
  }, 60_000);
  check("killed Workforce server is restarted by the supervisor", Boolean(back), `pid ${appPid} -> ${back}`);
  const reloaded = await waitFor(() => /\[workforce\] restarted and serving again/.test(mainLog().slice(offset)), 30_000);
  const page = reloaded && (await cdpEval("location.href").catch((e) => ({ result: String(e) })));
  check("window reloaded on the restarted server", reloaded && String(page.result).startsWith(BASE), page ? String(page.result) : "no reload logged");

  const kids = [listeners(GW_PORT)[0]?.pid, listeners(APP_PORT)[0]?.pid, ...descendants(shell.pid)].filter(Boolean);
  const tk = Date.now();
  shell.kill("SIGKILL"); // no chance to clean up: only the stdin lifelines remain
  const gone = await waitFor(() => kids.every((p) => !alive(p)), 40_000, 250);
  check("after SIGKILL of the shell, lifelines stop every child", gone, `${kids.length} processes, ${Date.now() - tk} ms; left: ${kids.filter(alive).join(", ")}`);
  check("ports free after shell SIGKILL", listeners(GW_PORT).length === 0 && listeners(APP_PORT).length === 0);
}

fs.mkdirSync(WORK, { recursive: true });
if (fs.existsSync(USER_DATA)) {
  console.error(`refusing to reuse ${USER_DATA}; pass an empty --work dir`);
  process.exit(2);
}
for (const p of [GW_PORT, APP_PORT, CDP_PORT]) {
  if (listeners(p).length) {
    console.error(`port ${p} is in use; stop whatever is listening there first`);
    process.exit(2);
  }
}
try {
  await run1();
  await run2();
} catch (e) {
  check("smoke test completed without exceptions", false, e.stack);
}
// Never leave anything behind, even after a failure: quit each shell this script launched
// (SIGTERM, then SIGKILL of the shell and its whole tree), then sweep the test ports.
const kill = (pid, sig) => {
  try {
    process.kill(pid, sig);
  } catch {
    /* gone */
  }
};
for (const shell of shells) {
  if (!alive(shell.pid)) continue;
  const tree = descendants(shell.pid);
  kill(shell.pid, "SIGTERM");
  if (!(await waitFor(() => !alive(shell.pid), 20_000, 250))) {
    check("leftover shell quit on SIGTERM during cleanup", false, `pid ${shell.pid} hung; killed`);
    kill(shell.pid, "SIGKILL");
  }
  for (const pid of tree) kill(pid, "SIGKILL");
}
for (const l of [GW_PORT, APP_PORT].flatMap(listeners)) kill(l.pid, "SIGKILL");
report.failed = failed;
if (values.json) fs.writeFileSync(values.json, JSON.stringify(report, null, 2) + "\n");
console.log(failed ? `\n${failed} check(s) FAILED` : "\nall checks passed");
process.exit(failed ? 1 : 0);
