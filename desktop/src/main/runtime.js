"use strict";
// Orchestrates the local stack: token -> ports -> OpenClaw provisioning -> Gateway ->
// Workforce server -> pairing watcher. Emits "status" events for the splash window.
const { spawnSync } = require("node:child_process");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const { openclawEnv, workforceEnv } = require("./env");
const { LogFile, createRedactor } = require("./logs");
const { provision, runCli, waitAppReady, waitGatewayStarted } = require("./openclaw");
const { PairingWatcher } = require("./pairing");
const { parsePortEnv, pickPort } = require("./ports");
const { ensurePrivateDir, loadOrCreateGatewayToken } = require("./secrets");
const { ManagedProcess, killTree } = require("./supervisor");

const GATEWAY_BASE_PORT = 38789;
const APP_BASE_PORT = 31000;
const EX_CONFIG = 78;

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/**
 * A pid plus its start time identifies one process (pids get reused). Next.js renames its
 * process title, so the command line is not a reliable identity.
 */
function processStartTime(pid) {
  if (process.platform === "win32") {
    const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}").CreationDate.ToUniversalTime().ToString("o")`], { encoding: "utf8", windowsHide: true, timeout: 15_000 });
    return r.status === 0 ? r.stdout.trim() : "";
  }
  const r = spawnSync("ps", ["-o", "lstart=", "-p", String(Number(pid))], { encoding: "utf8", timeout: 5_000, env: { ...process.env, LC_ALL: "C" } });
  return r.status === 0 ? r.stdout.trim() : "";
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

class DesktopRuntime extends EventEmitter {
  /**
   * @param {{ runtime: ReturnType<typeof import("./paths").runtimePaths>, state: ReturnType<typeof import("./paths").statePaths>,
   *   overrides?: { gatewayPort?: string, appPort?: string } }} o
   */
  constructor(o) {
    super();
    this.runtime = o.runtime;
    this.state = o.state;
    this.overrides = o.overrides ?? {};
    this.redactor = createRedactor();
    this.gateway = null;
    this.app = null;
    this.pairing = null;
    this.ports = null;
    this.stopping = false;
  }

  report(step, message, extra = {}) {
    this.mainLog?.line(`[status] ${step}: ${message}`);
    this.emit("status", { step, message, ...extra });
  }

  prepareDirs() {
    const s = this.state;
    for (const d of [s.userData, s.openclawRoot, s.openclawHome, s.stateDir, s.appDataDir, s.secretsDir, s.logsDir, s.runDir]) ensurePrivateDir(d);
    fs.mkdirSync(s.compileCacheDir, { recursive: true, mode: 0o700 });
  }

  checkRuntime() {
    for (const [what, p] of Object.entries({ node: this.runtime.node, openclaw: this.runtime.openclawEntry, server: `${this.runtime.workforceDir}/server.js`, launcher: this.runtime.appLauncher, policy: this.runtime.policyFile, delegation: this.runtime.delegationFile })) {
      if (!fs.existsSync(p)) throw new Error(`bundled runtime is incomplete: missing ${what} (${p})`);
    }
  }

  /** Children of a previous run that is gone (crash/SIGKILL) are stopped before we start. */
  async reapOrphans() {
    const recorded = readJson(this.state.childrenFile);
    if (!Array.isArray(recorded)) return;
    for (const c of recorded) {
      if (!Number.isInteger(c?.pid) || !c.started || !alive(c.pid)) continue;
      if (processStartTime(c.pid) !== c.started) continue; // pid reused by an unrelated process
      this.mainLog.line(`[orphans] stopping leftover ${c.name} (pid ${c.pid}) from a previous run`);
      try {
        process.kill(c.pid, "SIGTERM");
      } catch {
        /* gone */
      }
      for (let i = 0; i < 50 && alive(c.pid); i++) await new Promise((r) => setTimeout(r, 200));
      if (alive(c.pid)) killTree(c.pid);
    }
    fs.rmSync(this.state.childrenFile, { force: true });
  }

  recordChildren() {
    const list = [this.gateway, this.app]
      .filter((p) => p?.pid)
      .map((p) => {
        p.started ??= new Map();
        if (!p.started.has(p.pid)) p.started.set(p.pid, processStartTime(p.pid));
        return { name: p.o.name, pid: p.pid, started: p.started.get(p.pid) };
      });
    fs.writeFileSync(this.state.childrenFile, JSON.stringify(list) + "\n", { mode: 0o600 });
  }

  async choosePorts() {
    const last = readJson(this.state.portsFile) ?? {};
    const gatewayPort = await pickPort({ base: GATEWAY_BASE_PORT, preferred: last.gatewayPort, override: parsePortEnv(this.overrides.gatewayPort) });
    const appPort = await pickPort({ base: APP_BASE_PORT, preferred: last.appPort, override: parsePortEnv(this.overrides.appPort), exclude: [gatewayPort] });
    fs.writeFileSync(this.state.portsFile, JSON.stringify({ gatewayPort, appPort }) + "\n", { mode: 0o600 });
    return { gatewayPort, appPort };
  }

  cliCtx() {
    return { runtime: this.runtime, env: this.ocEnv, log: this.cliLog, redact: (t) => this.redactor.redact(t) };
  }

  async start() {
    this.stopping = false;
    this.report("prepare", "Preparing local data…");
    this.prepareDirs();
    this.mainLog = this.mainLog ?? new LogFile(this.state.logsDir, "main", this.redactor);
    this.cliLog = this.cliLog ?? new LogFile(this.state.logsDir, "openclaw-cli", this.redactor);
    this.checkRuntime();
    const token = loadOrCreateGatewayToken(this.state.gatewayTokenFile);
    this.redactor.addSecret(token);
    try {
      this.redactor.addSecret(fs.readFileSync(this.state.setupTokenFile, "utf8"));
    } catch {
      /* not created yet */
    }
    await this.reapOrphans();
    this.ports = await this.choosePorts();
    const { gatewayPort, appPort } = this.ports;
    this.mainLog.line(`[ports] gateway 127.0.0.1:${gatewayPort}, app 127.0.0.1:${appPort}`);

    this.ocEnv = openclawEnv({ runtime: this.runtime, state: this.state, gatewayPort, gatewayToken: token });
    await provision({ ...this.cliCtx(), state: this.state, gatewayPort, report: (step, msg) => this.report(step, msg) });

    this.report("gateway", "Starting the OpenClaw Gateway on loopback…");
    await this.startGateway(gatewayPort);

    this.report("app", "Starting Workforce…");
    this.app = new ManagedProcess({
      name: "workforce",
      command: this.runtime.node,
      args: [this.runtime.appLauncher, this.runtime.workforceDir],
      cwd: this.runtime.workforceDir,
      env: workforceEnv({ runtime: this.runtime, state: this.state, appPort, gatewayPort, gatewayToken: token }),
      log: new LogFile(this.state.logsDir, "workforce", this.redactor),
    });
    this.app.on("fatal", () => this.emit("fatal", { what: "Workforce server", logs: this.state.logsDir }));
    let spawns = 0;
    this.app.on("spawn", () => {
      this.recordChildren();
      if (++spawns === 1) return;
      // A supervised restart: tell the shell to reload the window once it serves again.
      waitAppReady({ port: appPort, timeoutMs: 90_000, isAlive: () => this.app?.running === true })
        .then(() => {
          this.mainLog.line("[workforce] restarted and serving again; reloading the window");
          this.emit("app-restarted");
        })
        .catch((e) => this.mainLog.line(`[workforce] restart did not become ready: ${e.message}`));
    });
    this.app.start();
    await waitAppReady({ port: appPort, timeoutMs: 90_000, isAlive: () => this.app.running });

    this.pairing = new PairingWatcher({ identityFile: this.state.identityFile, cliCtx: this.cliCtx(), log: this.mainLog, onState: (s) => this.emit("pairing", s) });
    this.pairing.start();
    this.report("ready", "Ready");
    return { appUrl: `http://127.0.0.1:${appPort}`, ...this.ports };
  }

  gatewayProcess(port) {
    const p = new ManagedProcess({
      name: "openclaw-gateway",
      command: this.runtime.node,
      args: [this.runtime.openclawEntry, "gateway", "run", "--bind", "loopback", "--port", String(port)],
      cwd: this.state.openclawHome,
      env: { ...this.ocEnv, OPENCLAW_GATEWAY_HOST_LIFELINE: "stdin" },
      log: this.gatewayLog ?? (this.gatewayLog = new LogFile(this.state.logsDir, "openclaw-gateway", this.redactor)),
    });
    p.on("spawn", () => this.recordChildren());
    p.on("fatal", () => this.emit("fatal", { what: "OpenClaw Gateway", logs: this.state.logsDir }));
    return p;
  }

  async startGateway(port) {
    for (let attempt = 0; attempt < 2; attempt++) {
      this.gateway = this.gatewayProcess(port);
      let exitInfo = null;
      const onExit = (e) => {
        exitInfo = e;
      };
      this.gateway.once("exit", onExit);
      this.gateway.start();
      try {
        await waitGatewayStarted({ port, timeoutMs: 180_000, isAlive: () => exitInfo === null });
        this.gateway.off("exit", onExit);
        return;
      } catch (e) {
        if (exitInfo?.code === EX_CONFIG && attempt === 0) {
          // Configuration-class failure (docs/gateway/embedding.md): run doctor once, retry once.
          await this.gateway.stop();
          this.report("gateway", "The Gateway reported a configuration problem; running openclaw doctor --fix…");
          await runCli(this.cliCtx(), ["doctor", "--fix", "--yes", "--non-interactive"], { timeoutMs: 300_000, label: "openclaw doctor --fix" });
          continue;
        }
        await this.gateway.stop();
        const detail = exitInfo ? ` (exit code ${exitInfo.code ?? exitInfo.signal})` : "";
        throw new Error(`${e.message}${detail}`);
      }
    }
    throw new Error("the Gateway configuration is still invalid after openclaw doctor --fix (exit 78)");
  }

  async stop() {
    if (this.stopping) return;
    this.stopping = true;
    this.pairing?.stop();
    this.mainLog?.line("[shutdown] stopping children");
    // Server first (it holds Gateway connections), then the Gateway.
    await this.app?.stop();
    await this.gateway?.stop();
    fs.rmSync(this.state.childrenFile, { force: true });
    this.mainLog?.line("[shutdown] done");
  }
}

module.exports = { DesktopRuntime, GATEWAY_BASE_PORT, APP_BASE_PORT };
