#!/usr/bin/env node
// Stages the already-built Workforce app (`pnpm build` at the repo root, output:
// "standalone") into resources/runtime/workforce, the way the Dockerfile does:
//   .next/standalone  -> workforce/
//   .next/static      -> workforce/.next/static
//   src/server/db/migrations -> workforce/migrations
// and copies the OpenClaw policy files into resources/runtime/ops.
//
// pnpm's standalone output contains relative symlinks. On macOS they are kept (and
// verified to stay inside the staged tree); on Windows they are dereferenced because
// the NSIS installer cannot carry symlinks.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(desktopDir, "..");
const runtimeDir = path.join(desktopDir, "resources", "runtime");
const target = path.join(runtimeDir, "workforce");

function log(msg) {
  process.stderr.write(`[stage-workforce] ${msg}\n`);
}

function walk(dir, visit) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    visit(p, e);
    if (e.isDirectory()) walk(p, visit);
  }
}

export function verifySymlinksInside(root) {
  let count = 0;
  const realRoot = fs.realpathSync(root);
  walk(root, (p, e) => {
    if (!e.isSymbolicLink()) return;
    count++;
    const link = fs.readlinkSync(p);
    if (path.isAbsolute(link)) throw new Error(`absolute symlink in staged app: ${path.relative(root, p)} -> ${link}`);
    const resolved = fs.realpathSync(p);
    if (resolved !== realRoot && !resolved.startsWith(realRoot + path.sep)) throw new Error(`symlink escapes staged app: ${path.relative(root, p)} -> ${link}`);
  });
  return count;
}

export function stageWorkforce({ dereference = process.platform === "win32" } = {}) {
  const standalone = path.join(repoRoot, ".next", "standalone");
  const serverJs = path.join(standalone, "server.js");
  if (!fs.existsSync(serverJs)) throw new Error(`${path.relative(repoRoot, serverJs)} not found; run \`pnpm build\` at the repo root first`);

  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(standalone, target, { recursive: true, dereference, verbatimSymlinks: !dereference });
  fs.cpSync(path.join(repoRoot, ".next", "static"), path.join(target, ".next", "static"), { recursive: true, dereference: true });
  fs.cpSync(path.join(repoRoot, "src", "server", "db", "migrations"), path.join(target, "migrations"), { recursive: true, dereference: true });
  if (!fs.existsSync(path.join(target, "migrations", "meta", "_journal.json"))) throw new Error("staged migrations have no meta/_journal.json");

  // Same guarantees as the Dockerfile: never ship local state or secrets.
  for (const f of fs.readdirSync(target)) if (f === ".env" || f.startsWith(".env.")) fs.rmSync(path.join(target, f), { force: true });
  for (const d of ["data", "evidence"]) if (fs.existsSync(path.join(target, d))) throw new Error(`standalone output contains ${d}/; refusing to ship it`);
  // Allow-list: anything else means file tracing pulled in the repo (local state, private docs).
  const allowed = new Set([".next", "node_modules", "package.json", "server.js", "src", "migrations"]);
  const extra = fs.readdirSync(target).filter((f) => !allowed.has(f));
  if (extra.length) throw new Error(`standalone output has unexpected entries: ${extra.join(", ")}; refusing to ship it`);

  const links = dereference ? 0 : verifySymlinksInside(target);
  log(`staged ${path.relative(desktopDir, target)} (${links} relative symlinks${dereference ? ", dereferenced" : ""})`);

  const ops = path.join(runtimeDir, "ops");
  fs.rmSync(ops, { recursive: true, force: true });
  fs.mkdirSync(ops, { recursive: true });
  for (const f of ["policy.json5", "delegation.initial.json5"]) fs.copyFileSync(path.join(repoRoot, "ops", "openclaw", f), path.join(ops, f));
  log(`staged ${path.relative(desktopDir, ops)} (policy.json5, delegation.initial.json5)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    stageWorkforce();
  } catch (e) {
    log(`ERROR: ${e.message}`);
    process.exit(1);
  }
}
