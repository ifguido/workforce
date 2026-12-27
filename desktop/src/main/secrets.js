"use strict";
// The Gateway shared token: 32 random bytes, hex, created once with mode 0600 in a
// 0700 directory under userData. It is passed to children only through their
// environment (OpenClaw stores an env SecretRef, never the plaintext) and is never
// logged or sent to the renderer.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const TOKEN_RE = /^[a-f0-9]{64}$/;

function ensurePrivateDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    /* filesystems without POSIX modes (Windows: per-user profile ACLs apply) */
  }
}

function loadOrCreateGatewayToken(file) {
  ensurePrivateDir(path.dirname(file));
  if (!fs.existsSync(file)) {
    const token = crypto.randomBytes(32).toString("hex");
    try {
      fs.writeFileSync(file, `${token}\n`, { mode: 0o600, flag: "wx" });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
  }
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* see ensurePrivateDir */
  }
  const token = fs.readFileSync(file, "utf8").trim();
  if (!TOKEN_RE.test(token)) throw new Error(`gateway token file ${file} is malformed; delete it to regenerate (pairings will be reset)`);
  return token;
}

module.exports = { loadOrCreateGatewayToken, ensurePrivateDir, TOKEN_RE };
