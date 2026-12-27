"use strict";
// OpenClaw CLI invocations (official package, bundled Node) and first-run provisioning,
// mirroring scripts/bootstrap.sh for a native loopback install:
//   onboard (fresh only) -> config patch policy.json5 (every start) ->
//   config patch delegation.initial.json5 (once) -> config validate.
const { spawn } = require("node:child_process");
const fs = require("node:fs");

const MAX_CAPTURE = 4 * 1024 * 1024;

class CliError extends Error {
  constructor(message, result) {
    super(message);
    this.result = result;
  }
}

/**
 * Runs `<node> openclaw.mjs ...args`. Output is captured (bounded) and, unless
 * `quiet`, written line by line to the redacting CLI log.
 * @returns {Promise<{ code: number|null, signal: string|null, stdout: string, stderr: string }>}
 */
function runCli({ runtime, env, log }, args, { timeoutMs = 120_000, quiet = false, label } = {}) {
  return new Promise((resolve, reject) => {
    const name = label ?? `openclaw ${args.slice(0, 2).join(" ")}`;
    log.line(`[cli] ${name}`);
    const child = spawn(runtime.node, [runtime.openclawEntry, ...args], { cwd: env.OPENCLAW_HOME, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let stdout = "";
    let stderr = "";
    const out = log.stream("[cli:out] ");
    const err = log.stream("[cli:err] ");
    child.stdout.on("data", (d) => {
      if (stdout.length < MAX_CAPTURE) stdout += d.toString("utf8");
      if (!quiet) out.write(d);
    });
    child.stderr.on("data", (d) => {
      if (stderr.length < MAX_CAPTURE) stderr += d.toString("utf8");
      err.write(d);
    });
    const timer = setTimeout(() => {
      log.line(`[cli] ${name} timed out after ${timeoutMs} ms`);
      child.kill("SIGKILL");
    }, timeoutMs);
    child.once("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.once("close", (code, signal) => {
      clearTimeout(timer);
      out.end();
      err.end();
      log.line(`[cli] ${name} -> exit ${code}${signal ? ` (${signal})` : ""}`);
      resolve({ code, signal, stdout, stderr });
    });
  });
}

async function runCliOk(ctx, args, opts) {
  const r = await runCli(ctx, args, opts);
  if (r.code !== 0) {
    const tail = ctx.redact((r.stderr || r.stdout).trim().split(/\r?\n/).slice(-3).join(" | "));
    throw new CliError(`${opts?.label ?? `openclaw ${args.slice(0, 2).join(" ")}`} failed (exit ${r.code})${tail ? `: ${tail}` : ""}`, r);
  }
  return r;
}

/** Extracts the JSON object a CLI printed (some commands print a preamble first). */
function parseCliJson(raw) {
  const i = raw.indexOf("{");
  if (i < 0) throw new Error("no JSON object in CLI output");
  return JSON.parse(raw.slice(i));
}

function onboardArgs(gatewayPort) {
  return [
    "onboard", "--non-interactive", "--accept-risk", "--skip-health", "--mode", "local",
    "--auth-choice", "skip",
    "--gateway-auth", "token", "--gateway-token-ref-env", "OPENCLAW_GATEWAY_TOKEN",
    "--gateway-bind", "loopback", "--gateway-port", String(gatewayPort),
    "--skip-channels", "--skip-skills", "--skip-search", "--skip-hooks", "--skip-ui",
    "--no-install-daemon", "--suppress-gateway-token-output", "--json",
  ];
}

/**
 * @param {{ runtime, state, env, log, redact, gatewayPort: number, report: (step: string, msg: string) => void }} ctx
 */
async function provision(ctx) {
  const { runtime, state, report } = ctx;
  const fresh = !fs.existsSync(state.configPath);
  if (fresh) {
    // A previous seed belongs to a config that no longer exists.
    fs.rmSync(state.delegationSeededMarker, { force: true });
    report("onboard", "Running OpenClaw's official non-interactive onboarding (first run)…");
    const r = await runCliOk(ctx, onboardArgs(ctx.gatewayPort), { timeoutMs: 300_000, label: "openclaw onboard --non-interactive" });
    const summary = parseCliJson(r.stdout);
    if (summary.ok !== true || summary.gateway?.bind !== "loopback" || summary.gateway?.authMode !== "token") {
      throw new Error(`onboarding returned an unexpected result: ${JSON.stringify({ ok: summary.ok, gateway: summary.gateway })}`);
    }
    if (!fs.existsSync(state.configPath)) throw new Error("onboarding finished but wrote no openclaw.json");
  }

  report("policy", "Applying the Workforce tool policy…");
  await runCliOk(ctx, ["config", "patch", "--file", runtime.policyFile], { label: "openclaw config patch policy.json5" });

  if (!fs.existsSync(state.delegationSeededMarker)) {
    report("policy", "Seeding the directed-delegation allowlist (fresh install)…");
    await runCliOk(ctx, ["config", "patch", "--file", runtime.delegationFile], { label: "openclaw config patch delegation.initial.json5" });
    fs.writeFileSync(state.delegationSeededMarker, JSON.stringify({ seededAt: new Date().toISOString() }) + "\n", { mode: 0o600 });
  }

  const v = await runCliOk(ctx, ["config", "validate", "--json"], { label: "openclaw config validate" });
  const result = parseCliJson(v.stdout);
  if (result.valid !== true) throw new Error(`OpenClaw config failed validation: ${ctx.redact(JSON.stringify(result.errors ?? result))}`);
  return { fresh };
}

/** Resolves when GET /startupz reports `status: "started"` (docs/gateway/health.md). */
async function waitGatewayStarted({ port, timeoutMs, isAlive }) {
  const deadline = Date.now() + timeoutMs;
  let last = "no response";
  while (Date.now() < deadline) {
    if (isAlive && !isAlive()) throw new Error("the Gateway process exited during startup");
    try {
      const res = await fetch(`http://127.0.0.1:${port}/startupz`, { signal: AbortSignal.timeout(2_000) });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.status === "started") return body;
      last = `HTTP ${res.status} ${body.status ?? ""}`.trim();
    } catch (e) {
      last = e.cause?.code ?? e.name ?? String(e);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`the Gateway did not become ready within ${Math.round(timeoutMs / 1000)} s (last: ${last})`);
}

/** Resolves when the Workforce server answers /login with a non-5xx status (as the Dockerfile healthcheck). */
async function waitAppReady({ port, timeoutMs, isAlive }) {
  const deadline = Date.now() + timeoutMs;
  let last = "no response";
  while (Date.now() < deadline) {
    if (isAlive && !isAlive()) throw new Error("the Workforce server exited during startup");
    try {
      const res = await fetch(`http://127.0.0.1:${port}/login`, { redirect: "manual", signal: AbortSignal.timeout(3_000) });
      if (res.status < 500) return res.status;
      last = `HTTP ${res.status}`;
    } catch (e) {
      last = e.cause?.code ?? e.name ?? String(e);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`the Workforce server did not become ready within ${Math.round(timeoutMs / 1000)} s (last: ${last})`);
}

module.exports = { runCli, runCliOk, parseCliJson, onboardArgs, provision, waitGatewayStarted, waitAppReady, CliError };
