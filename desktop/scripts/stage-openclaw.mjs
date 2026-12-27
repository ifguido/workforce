#!/usr/bin/env node
// Installs the pinned OpenClaw Gateway (desktop/runtime/package.json + package-lock.json)
// into resources/runtime/openclaw with the BUNDLED Node.js and its npm, so platform
// prebuilds (optionalDependencies) match the runtime that will execute them.
//
// Install scripts: `npm ci --ignore-scripts` skips every dependency script. Of the three
// packages that declare one (see the lockfile's hasInstallScript):
//   - openclaw: its preinstall/postinstall complete a "package lifecycle" (prune stale
//     dist files, verify the @openclaw/fs-safe native prebuild, remove the
//     .openclaw-lifecycle-pending marker). If the marker stays, the first CLI run tries
//     to finish it INSIDE the package directory, which is read-only in a signed app.
//     So we run exactly those two official scripts here, with the bundled Node and an
//     isolated HOME/state, and then assert the marker is gone.
//   - esbuild: its postinstall only optimises the binary lookup; the platform binary
//     comes from the @esbuild/<platform> optional dependency.
//   - protobufjs: its postinstall only prints a version-compatibility notice.
//
// Usage: node scripts/stage-openclaw.mjs [--node-dist <dir>]   (defaults to fetch-node's cache)
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { distDirName, distLayout } from "./fetch-node.mjs";

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lockDir = path.join(desktopDir, "runtime");
const stageDir = path.join(desktopDir, "resources", "runtime", "openclaw");
const OPENCLAW_VERSION = JSON.parse(fs.readFileSync(path.join(lockDir, "package.json"), "utf8")).dependencies.openclaw;

function log(msg) {
  process.stderr.write(`[stage-openclaw] ${msg}\n`);
}

function run(cmd, args, opts) {
  log(`$ ${path.basename(cmd)} ${args.map((a) => (a.includes(desktopDir) ? path.relative(desktopDir, a) : a)).join(" ")}`);
  const r = spawnSync(cmd, args, { stdio: ["ignore", "inherit", "inherit"], ...opts });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${path.basename(cmd)} exited with ${r.status}`);
  return r;
}

/** Environment that cannot reach the user's real OpenClaw state (~/.openclaw) or home. */
function isolatedEnv(scratch) {
  const home = path.join(scratch, "home");
  const state = path.join(scratch, "state");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(state, { recursive: true });
  const keep = ["PATH", "SystemRoot", "SYSTEMROOT", "windir", "ComSpec", "COMSPEC", "PATHEXT", "TEMP", "TMP", "TMPDIR", "LANG"];
  const env = {};
  for (const k of keep) if (process.env[k] !== undefined) env[k] = process.env[k];
  return {
    ...env,
    HOME: home,
    USERPROFILE: home,
    OPENCLAW_HOME: home,
    OPENCLAW_STATE_DIR: state,
    OPENCLAW_CONFIG_PATH: path.join(state, "openclaw.json"),
    OPENCLAW_WORKSPACE_DIR: path.join(state, "workspace"),
    OPENCLAW_GATEWAY_PORT: "1", // never a real Gateway port; nothing here connects
    NODE_DISABLE_COMPILE_CACHE: "1",
    npm_config_cache: process.env.npm_config_cache ?? path.join(os.homedir(), ".npm"),
    npm_config_update_notifier: "false",
    npm_config_fund: "false",
    npm_config_audit: "false",
  };
}

export function stageOpenclaw({ nodeDist }) {
  const { node, npmCli } = distLayout(nodeDist, process.platform);
  if (!fs.existsSync(node) || !fs.existsSync(npmCli)) throw new Error(`bundled Node distribution not found at ${nodeDist}; run fetch-node.mjs first`);

  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });
  for (const f of ["package.json", "package-lock.json"]) fs.copyFileSync(path.join(lockDir, f), path.join(stageDir, f));

  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "wf-stage-openclaw-"));
  try {
    const env = isolatedEnv(scratch);
    run(node, [npmCli, "ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund", "--loglevel=warn"], { cwd: stageDir, env });

    const pkgRoot = path.join(stageDir, "node_modules", "openclaw");
    const pkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, "package.json"), "utf8"));
    if (pkg.version !== OPENCLAW_VERSION) throw new Error(`installed openclaw ${pkg.version}, expected ${OPENCLAW_VERSION}`);

    // The package's own lifecycle scripts, run explicitly (see header).
    for (const script of ["preinstall", "postinstall"]) {
      const m = /^node (scripts\/[\w.-]+\.mjs)$/.exec(pkg.scripts?.[script] ?? "");
      if (!m) throw new Error(`unexpected openclaw ${script} script: ${pkg.scripts?.[script]}`);
      run(node, [path.join(pkgRoot, m[1])], { cwd: pkgRoot, env: { ...env, npm_lifecycle_event: script } });
    }
    for (const marker of [".openclaw-lifecycle-pending", "dist/openclaw-install-guard", ".openclaw-lifecycle-lock"]) {
      if (fs.existsSync(path.join(pkgRoot, marker))) throw new Error(`openclaw package lifecycle incomplete: ${marker} still present`);
    }

    // The CLI entry point declared by the package (`bin.openclaw`).
    const bin = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.openclaw;
    if (bin !== "openclaw.mjs") throw new Error(`unexpected openclaw bin entry: ${JSON.stringify(pkg.bin)}`);
    const v = spawnSync(node, [path.join(pkgRoot, bin), "--version"], { cwd: scratch, env, encoding: "utf8", timeout: 120_000 });
    if (v.status !== 0 || !v.stdout.includes(OPENCLAW_VERSION)) {
      throw new Error(`openclaw --version failed (${v.status}): ${(v.stdout + v.stderr).slice(0, 500)}`);
    }
    log(`openclaw --version: ${v.stdout.trim()}`);

    // Shims are not used (the app spawns <node> openclaw.mjs directly) and are symlinks/cmd files.
    fs.rmSync(path.join(stageDir, "node_modules", ".bin"), { recursive: true, force: true });
    fs.rmSync(path.join(stageDir, "node_modules", ".package-lock.json"), { force: true });

    // Nothing may be left behind that the app would have to write to at runtime.
    if (fs.existsSync(path.join(pkgRoot, ".openclaw-lifecycle-pending"))) throw new Error("lifecycle marker reappeared");

    fs.writeFileSync(
      path.join(stageDir, "STAGED.json"),
      JSON.stringify({ openclaw: OPENCLAW_VERSION, entry: `node_modules/openclaw/${bin}`, node: process.versions.node, platform: process.platform, arch: process.arch }, null, 2) + "\n",
    );
    return { entry: path.join(pkgRoot, bin) };
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { "node-dist": { type: "string" } } });
  const nodeDist = values["node-dist"] ?? path.join(desktopDir, ".cache", "node", distDirName(process.platform, process.arch));
  try {
    const r = stageOpenclaw({ nodeDist });
    log(`staged ${path.relative(desktopDir, r.entry)}`);
  } catch (e) {
    log(`ERROR: ${e.message}`);
    process.exit(1);
  }
}
