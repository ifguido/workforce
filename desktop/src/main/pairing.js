"use strict";
// Native equivalent of scripts/approve-device.sh: approve ONLY the pending pairing
// request whose deviceId matches the Workforce server's own identity file, and only
// for role operator from the gateway-client/backend client with read/write/admin scopes.
//
// Observed with OpenClaw 2026.12.21 on a native loopback install: the Workforce backend
// connects from 127.0.0.1 with the shared token and is authorized without a pairing
// request (`auth=token`), so usually there is nothing to approve. This watcher is the
// safety net for Gateways that do require pairing (e.g. a future release or a stricter
// config). It never approves anything it cannot attribute to our device.
const crypto = require("node:crypto");
const fs = require("node:fs");
const { parseCliJson, runCli } = require("./openclaw");

const ALLOWED_SCOPES = new Set(["operator.read", "operator.write", "operator.admin"]);
const DEVICE_ID_RE = /^[a-f0-9]{64}$/;
const REQUEST_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

/** Reads the device identity and checks deviceId == sha256(raw Ed25519 public key), as the app does. */
function readDeviceId(identityFile) {
  const parsed = JSON.parse(fs.readFileSync(identityFile, "utf8"));
  const der = crypto.createPublicKey(parsed.publicKeyPem).export({ type: "spki", format: "der" });
  if (der.length !== 44 || !der.subarray(0, 12).equals(ED25519_SPKI_PREFIX)) throw new Error("identity public key is not Ed25519");
  const derived = crypto.createHash("sha256").update(der.subarray(12)).digest("hex");
  if (!DEVICE_ID_RE.test(parsed.deviceId) || parsed.deviceId !== derived) throw new Error("identity deviceId does not match its public key");
  return parsed.deviceId;
}

/**
 * Pure decision on a `devices list --json` result.
 * @returns {{ action: "approve", requestId: string } | { action: "done", reason: string } | { action: "refuse", reason: string } | { action: "wait" }}
 */
function decidePairing(list, deviceId) {
  const pending = (Array.isArray(list?.pending) ? list.pending : []).filter((p) => p?.deviceId === deviceId);
  if (pending.length) {
    const r = pending[pending.length - 1];
    if (r.role !== "operator" || r.clientId !== "gateway-client" || r.clientMode !== "backend") {
      return { action: "refuse", reason: `unexpected request shape (role=${r.role}, client=${r.clientId}/${r.clientMode})` };
    }
    const scopes = Array.isArray(r.scopes) ? r.scopes : [];
    const extra = scopes.filter((s) => !ALLOWED_SCOPES.has(s));
    if (extra.length) return { action: "refuse", reason: `unexpected scopes requested: ${extra.join(", ")}` };
    if (typeof r.requestId !== "string" || !REQUEST_ID_RE.test(r.requestId)) return { action: "refuse", reason: "malformed requestId" };
    return { action: "approve", requestId: r.requestId };
  }
  const paired = (Array.isArray(list?.paired) ? list.paired : []).some((d) => d?.deviceId === deviceId);
  if (paired) return { action: "done", reason: "already paired" };
  return { action: "wait" };
}

class PairingWatcher {
  /**
   * @param {{ identityFile: string, cliCtx: object, log: import("./logs").LogFile, delaysMs?: number[], onState?: (s: string) => void }} o
   */
  constructor(o) {
    this.o = { delaysMs: [2_000, 4_000, 8_000, 15_000, 30_000, 60_000], ...o };
    this.stopped = false;
    this.timer = null;
    this.state = "waiting-for-identity";
  }

  setState(s, detail) {
    this.state = s;
    this.o.log.line(`[pairing] ${s}${detail ? `: ${detail}` : ""}`);
    this.o.onState?.(s);
  }

  sleep(ms) {
    return new Promise((resolve) => {
      this.wake = resolve;
      this.timer = setTimeout(resolve, ms);
    });
  }

  async run() {
    // The Workforce server creates its identity lazily, on its first Gateway connection
    // (first authenticated request), so wait for the file before asking the Gateway.
    while (!this.stopped && !fs.existsSync(this.o.identityFile)) await this.sleep(2_000);
    if (this.stopped) return;
    let deviceId;
    try {
      deviceId = readDeviceId(this.o.identityFile);
    } catch (e) {
      this.setState("refused", `cannot use identity file: ${e.message}`);
      return;
    }
    const short = `${deviceId.slice(0, 12)}…`;
    for (const delay of this.o.delaysMs) {
      await this.sleep(delay);
      if (this.stopped) return;
      let decision;
      try {
        const r = await runCli(this.o.cliCtx, ["devices", "list", "--json"], { quiet: true, timeoutMs: 60_000, label: "openclaw devices list --json" });
        if (r.code !== 0) throw new Error(`exit ${r.code}`);
        decision = decidePairing(parseCliJson(r.stdout), deviceId);
      } catch (e) {
        this.o.log.line(`[pairing] devices list failed (${e.message}); will retry`);
        continue;
      }
      if (decision.action === "done") return this.setState("paired", `device ${short} ${decision.reason}`);
      if (decision.action === "refuse") return this.setState("refused", `not approving request for device ${short}: ${decision.reason}`);
      if (decision.action === "approve") {
        this.o.log.line(`[pairing] approving request ${decision.requestId} for device ${short} (operator.read/write/admin)`);
        const r = await runCli(this.o.cliCtx, ["devices", "approve", decision.requestId, "--json"], { quiet: true, timeoutMs: 60_000, label: "openclaw devices approve" });
        if (r.code === 0) return this.setState("approved", `device ${short}`);
        this.o.log.line(`[pairing] approve failed (exit ${r.code}); will retry`);
      }
    }
    this.setState("not-required", `no pending pairing request for device ${short}; the Gateway authorized the Workforce backend with the shared token on loopback`);
  }

  start() {
    this.run().catch((e) => this.o.log.line(`[pairing] watcher error: ${e.message}`));
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.wake?.();
  }
}

module.exports = { decidePairing, readDeviceId, PairingWatcher, ALLOWED_SCOPES };
