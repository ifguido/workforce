#!/usr/bin/env node
// Downloads the official Node.js runtime that the desktop app bundles, verifies it,
// and stages only the executable (plus its license) into resources/runtime/node.
//
// Verification is two-fold:
//   1. the archive's SHA-256 must match the line for it in the official
//      SHASUMS256.txt downloaded from nodejs.org for the same release, and
//   2. both must match the hashes pinned below (copied from that file when the
//      version was pinned), so a tampered mirror cannot swap archive and list together.
//
// Usage: node scripts/fetch-node.mjs [--platform darwin|win32] [--arch arm64|x64]
// Prints the extracted distribution directory (used by stage-openclaw.mjs to find npm).
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

export const NODE_VERSION = "24.24.0";
// From https://nodejs.org/dist/v24.24.0/SHASUMS256.txt
const PINNED_SHA256 = {
  "node-v24.24.0-darwin-arm64.tar.gz": "a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14",
  "node-v24.24.0-darwin-x64.tar.gz": "584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272",
  "node-v24.24.0-win-x64.zip": "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc",
};

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cacheDir = path.join(desktopDir, ".cache", "node");
const stageDir = path.join(desktopDir, "resources", "runtime", "node");

export function archiveName(platform, arch) {
  if (platform === "darwin") return `node-v${NODE_VERSION}-darwin-${arch}.tar.gz`;
  if (platform === "win32") return `node-v${NODE_VERSION}-win-${arch}.zip`;
  throw new Error(`unsupported platform ${platform}`);
}

export function distDirName(platform, arch) {
  return archiveName(platform, arch).replace(/\.(tar\.gz|zip)$/, "");
}

/** Paths inside an extracted official distribution. */
export function distLayout(distDir, platform) {
  return platform === "win32"
    ? { node: path.join(distDir, "node.exe"), npmCli: path.join(distDir, "node_modules", "npm", "bin", "npm-cli.js"), license: path.join(distDir, "LICENSE") }
    : { node: path.join(distDir, "bin", "node"), npmCli: path.join(distDir, "lib", "node_modules", "npm", "bin", "npm-cli.js"), license: path.join(distDir, "LICENSE") };
}

/** Returns the hash listed for `name` in a SHASUMS256.txt body, or null. */
export function lookupShasum(shasumsText, name) {
  for (const line of shasumsText.split(/\r?\n/)) {
    const m = line.match(/^([a-f0-9]{64})\s+\*?(\S+)$/);
    if (m && m[2] === name) return m[1];
  }
  return null;
}

function sha256File(file) {
  const h = createHash("sha256");
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.allocUnsafe(1 << 20);
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest("hex");
}

async function download(url, dest) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
  const tmp = `${dest}.part`;
  fs.writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
  fs.renameSync(tmp, dest);
}

function log(msg) {
  process.stderr.write(`[fetch-node] ${msg}\n`);
}

export async function fetchNode({ platform = process.platform, arch = process.arch } = {}) {
  const name = archiveName(platform, arch);
  const pinned = PINNED_SHA256[name];
  if (!pinned) throw new Error(`no pinned SHA-256 for ${name}; add it from the official SHASUMS256.txt`);
  fs.mkdirSync(cacheDir, { recursive: true });

  const base = `https://nodejs.org/dist/v${NODE_VERSION}`;
  const shasumsPath = path.join(cacheDir, `SHASUMS256-v${NODE_VERSION}.txt`);
  log(`downloading ${base}/SHASUMS256.txt`);
  await download(`${base}/SHASUMS256.txt`, shasumsPath);
  const official = lookupShasum(fs.readFileSync(shasumsPath, "utf8"), name);
  if (!official) throw new Error(`${name} is not listed in the official SHASUMS256.txt`);
  if (official !== pinned) throw new Error(`official SHASUMS256.txt lists ${official} for ${name}, but ${pinned} is pinned`);

  const archive = path.join(cacheDir, name);
  if (!fs.existsSync(archive) || sha256File(archive) !== official) {
    log(`downloading ${base}/${name}`);
    await download(`${base}/${name}`, archive);
  } else {
    log(`using cached ${name}`);
  }
  const actual = sha256File(archive);
  if (actual !== official) {
    fs.rmSync(archive, { force: true });
    throw new Error(`SHA-256 mismatch for ${name}: got ${actual}, expected ${official}`);
  }
  log(`verified SHA-256 ${actual} (${name})`);

  // Extract into a fresh directory with bsdtar, which handles .tar.gz and .zip. On Windows
  // use the system one explicitly: Git Bash puts GNU tar (no zip support) first on PATH.
  const distDir = path.join(cacheDir, distDirName(platform, arch));
  fs.rmSync(distDir, { recursive: true, force: true });
  const tar = process.platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
  const r = spawnSync(tar, ["-xf", archive, "-C", cacheDir], { stdio: "inherit" });
  if (r.status !== 0) throw new Error(`failed to extract ${name}`);
  const layout = distLayout(distDir, platform);
  if (!fs.existsSync(layout.node)) throw new Error(`extracted archive has no ${layout.node}`);

  // Stage only the executable and its license; npm/corepack/headers are not shipped.
  fs.rmSync(stageDir, { recursive: true, force: true });
  const target = platform === "win32" ? path.join(stageDir, "node.exe") : path.join(stageDir, "bin", "node");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(layout.node, target);
  if (platform !== "win32") fs.chmodSync(target, 0o755);
  fs.copyFileSync(layout.license, path.join(stageDir, "LICENSE"));
  fs.writeFileSync(
    path.join(stageDir, "VERSION.json"),
    JSON.stringify({ version: NODE_VERSION, archive: name, sha256: actual, source: `${base}/${name}` }, null, 2) + "\n",
  );

  if (platform === process.platform && arch === process.arch) {
    const v = spawnSync(target, ["--version"], { encoding: "utf8" });
    if (v.stdout.trim() !== `v${NODE_VERSION}`) throw new Error(`staged node reports ${v.stdout.trim() || v.error}`);
    log(`staged ${path.relative(desktopDir, target)} (${v.stdout.trim()})`);
  }
  return { distDir, ...layout, staged: target };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { platform: { type: "string" }, arch: { type: "string" } } });
  fetchNode({ platform: values.platform, arch: values.arch })
    .then((r) => process.stdout.write(`${r.distDir}\n`))
    .catch((e) => {
      log(`ERROR: ${e.message}`);
      process.exit(1);
    });
}
