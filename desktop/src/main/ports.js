"use strict";
// Loopback port selection. Production scans upward from a base (38789 for the
// Gateway, 31000 for the app) and prefers the port used last time so the app origin
// stays stable; a test override is used exactly or fails. Ports that belong to a
// personal OpenClaw install or the Docker dev stack are never chosen.
const net = require("node:net");

const NEVER = new Set([18789, 18790, 18791, 18792, 18793, 28789, 3000]);

function canBind(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.once("error", () => resolve(false));
    srv.listen({ port, host, exclusive: true }, () => srv.close(() => resolve(true)));
  });
}

/** True if something accepts connections on host:port (covers wildcard listeners). */
function isListening(port, host = "127.0.0.1", timeoutMs = 400) {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host });
    const done = (v) => {
      sock.destroy();
      resolve(v);
    };
    sock.setTimeout(timeoutMs, () => done(false));
    sock.once("connect", () => done(true));
    sock.once("error", () => done(false));
  });
}

async function isFree(port) {
  if (NEVER.has(port)) return false;
  if (await isListening(port)) return false;
  if (await isListening(port, "::1")) return false;
  return canBind(port);
}

/**
 * @param {{ base: number, preferred?: number, override?: number, exclude?: number[], span?: number }} o
 */
async function pickPort({ base, preferred, override, exclude = [], span = 200 }) {
  const excluded = new Set(exclude);
  if (override !== undefined) {
    if (!Number.isInteger(override) || override < 1024 || override > 65535) throw new Error(`invalid port override ${override}`);
    if (NEVER.has(override)) throw new Error(`port ${override} is reserved for another OpenClaw/Workforce install and is never used`);
    if (excluded.has(override) || !(await isFree(override))) throw new Error(`port ${override} (override) is already in use on 127.0.0.1`);
    return override;
  }
  if (preferred && !excluded.has(preferred) && preferred >= base && preferred < base + span && (await isFree(preferred))) return preferred;
  for (let p = base; p < base + span; p++) {
    if (!excluded.has(p) && (await isFree(p))) return p;
  }
  throw new Error(`no free loopback port in ${base}-${base + span - 1}`);
}

function parsePortEnv(value) {
  if (value === undefined || value === "") return undefined;
  const n = Number(value);
  if (!Number.isInteger(n)) throw new Error(`invalid port value ${JSON.stringify(value)}`);
  return n;
}

module.exports = { pickPort, isFree, isListening, parsePortEnv, NEVER };
