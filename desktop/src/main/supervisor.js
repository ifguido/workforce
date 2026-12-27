"use strict";
// Supervises one long-running child (Gateway or Workforce server).
//  - stdin is a pipe that the child treats as a lifeline: if this process dies, even
//    by SIGKILL, the pipe closes and the child shuts itself down.
//  - unexpected exits are restarted with backoff, at most `maxRestarts` per window.
//  - stop(): close the lifeline, then SIGTERM, then SIGKILL (Windows: taskkill /T /F).
const { spawn, spawnSync } = require("node:child_process");
const { EventEmitter } = require("node:events");

class ManagedProcess extends EventEmitter {
  /**
   * @param {{ name: string, command: string, args: string[], cwd: string, env: Record<string,string>,
   *   log: import("./logs").LogFile, maxRestarts?: number, windowMs?: number, stopTimeoutMs?: number }} o
   */
  constructor(o) {
    super();
    this.o = { maxRestarts: 4, windowMs: 10 * 60_000, stopTimeoutMs: 15_000, ...o };
    this.child = null;
    this.stopping = false;
    this.restarts = [];
    this.restartTimer = null;
    this.exitWaiters = [];
  }

  get pid() {
    return this.child?.pid;
  }

  get running() {
    return Boolean(this.child && this.child.exitCode === null && this.child.signalCode === null);
  }

  start() {
    if (this.child) return;
    this.stopping = false;
    const { name, command, args, cwd, env, log } = this.o;
    log.line(`[supervisor] starting ${name}`);
    const child = spawn(command, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    this.child = child;
    const out = log.stream("");
    const err = log.stream("");
    child.stdout.on("data", (d) => out.write(d));
    child.stderr.on("data", (d) => err.write(d));
    child.stdin.on("error", () => {}); // EPIPE when the child exits first
    child.once("error", (e) => {
      log.line(`[supervisor] ${name} failed to spawn: ${e.message}`);
    });
    child.once("close", (code, signal) => {
      out.end();
      err.end();
      if (this.child === child) this.child = null;
      log.line(`[supervisor] ${name} exited code=${code} signal=${signal}${this.stopping ? " (requested)" : ""}`);
      for (const w of this.exitWaiters.splice(0)) w({ code, signal });
      this.emit("exit", { code, signal, expected: this.stopping });
      if (!this.stopping) this.scheduleRestart(code, signal);
    });
    this.emit("spawn", child.pid);
  }

  scheduleRestart(code, signal) {
    const now = Date.now();
    this.restarts = this.restarts.filter((t) => now - t < this.o.windowMs);
    if (this.restarts.length >= this.o.maxRestarts) {
      this.o.log.line(`[supervisor] ${this.o.name} crashed ${this.restarts.length + 1} times within ${Math.round(this.o.windowMs / 60000)} min; giving up`);
      this.emit("fatal", { code, signal });
      return;
    }
    const delay = Math.min(1000 * 2 ** this.restarts.length, 16_000);
    this.restarts.push(now);
    this.o.log.line(`[supervisor] restarting ${this.o.name} in ${delay} ms (${this.restarts.length}/${this.o.maxRestarts})`);
    this.emit("restarting", { delay, attempt: this.restarts.length });
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (!this.stopping) this.start();
    }, delay);
  }

  waitExit(timeoutMs) {
    if (!this.child) return Promise.resolve(true);
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve(false), timeoutMs);
      this.exitWaiters.push(() => {
        clearTimeout(t);
        resolve(true);
      });
    });
  }

  async stop() {
    this.stopping = true;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    const child = this.child;
    if (!child) return;
    const { name, log, stopTimeoutMs } = this.o;
    log.line(`[supervisor] stopping ${name} (pid ${child.pid})`);
    child.stdin.end(); // lifeline: graceful shutdown on every platform
    if (await this.waitExit(Math.min(5_000, stopTimeoutMs))) return;
    if (process.platform !== "win32") {
      child.kill("SIGTERM");
      if (await this.waitExit(stopTimeoutMs)) return;
    }
    log.line(`[supervisor] ${name} did not stop in time; killing`);
    killTree(child.pid);
    await this.waitExit(5_000);
  }
}

function killTree(pid) {
  if (!pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    return;
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    /* already gone */
  }
}

module.exports = { ManagedProcess, killTree };
