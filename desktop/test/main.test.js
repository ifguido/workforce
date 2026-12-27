"use strict";
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { decidePairing, readDeviceId } = require("../src/main/pairing");
const { createRedactor } = require("../src/main/logs");
const { openclawEnv, workforceEnv } = require("../src/main/env");
const { pickPort, NEVER } = require("../src/main/ports");
const { runtimePaths, statePaths } = require("../src/main/paths");
const { loadOrCreateGatewayToken } = require("../src/main/secrets");
const { parseCliJson, onboardArgs } = require("../src/main/openclaw");

const DEV = "a".repeat(64);
const OTHER = "b".repeat(64);
const req = (o = {}) => ({ requestId: "req-1", deviceId: DEV, role: "operator", clientId: "gateway-client", clientMode: "backend", scopes: ["operator.read", "operator.write", "operator.admin"], ...o });

test("pairing: approves only our device's well-formed operator request", () => {
  assert.deepEqual(decidePairing({ pending: [req()], paired: [] }, DEV), { action: "approve", requestId: "req-1" });
  assert.deepEqual(decidePairing({ pending: [req({ deviceId: OTHER })], paired: [] }, DEV), { action: "wait" });
  assert.equal(decidePairing({ pending: [req({ role: "node" })] }, DEV).action, "refuse");
  assert.equal(decidePairing({ pending: [req({ clientId: "control-ui" })] }, DEV).action, "refuse");
  assert.equal(decidePairing({ pending: [req({ clientMode: "ui" })] }, DEV).action, "refuse");
  assert.equal(decidePairing({ pending: [req({ scopes: ["operator.read", "operator.pairing"] })] }, DEV).action, "refuse");
  assert.equal(decidePairing({ pending: [req({ requestId: "--latest" })] }, DEV).action, "refuse");
  assert.deepEqual(decidePairing({ pending: [], paired: [{ deviceId: DEV }] }, DEV), { action: "done", reason: "already paired" });
  assert.deepEqual(decidePairing({}, DEV), { action: "wait" });
  // Newest request for our device wins (supersede semantics).
  assert.deepEqual(decidePairing({ pending: [req({ requestId: "old" }), req({ requestId: "new" })] }, DEV), { action: "approve", requestId: "new" });
});

test("pairing: deviceId must be sha256 of the raw Ed25519 key", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wf-test-"));
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const raw = publicKey.export({ type: "spki", format: "der" }).subarray(12);
  const deviceId = crypto.createHash("sha256").update(raw).digest("hex");
  const file = path.join(dir, "identity.json");
  fs.writeFileSync(file, JSON.stringify({ deviceId, publicKeyPem, privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString() }));
  assert.equal(readDeviceId(file), deviceId);
  fs.writeFileSync(file, JSON.stringify({ deviceId: OTHER, publicKeyPem }));
  assert.throws(() => readDeviceId(file), /does not match/);
});

test("redactor removes registered secrets and generic secret shapes", () => {
  const r = createRedactor();
  const token = crypto.randomBytes(32).toString("hex");
  r.addSecret(token);
  r.addSecret("short"); // ignored: too short to be a meaningful literal
  assert.equal(r.redact(`connecting with ${token}`), "connecting with [REDACTED]");
  assert.equal(r.redact(`x ${crypto.randomBytes(32).toString("hex")} y`), "x [REDACTED_HEX] y");
  assert.equal(r.redact('{"token":"abcdefghij"}'), '{"token":"[REDACTED]"}');
  assert.equal(r.redact("Authorization: Bearer abc.def.ghijkl"), "Authorization: Bearer [REDACTED]");
  assert.equal(r.redact("ws://h/?token=abc123&x=1"), "ws://h/?token=[REDACTED]&x=1");
  assert.equal(r.redact("short and fine"), "short and fine");
});

test("child environments are allowlisted and fully isolated from the real home", () => {
  const runtime = runtimePaths({ isPackaged: true, resourcesPath: "/Apps/Workforce.app/Contents/Resources", platform: "darwin" });
  const state = statePaths("/u/Workforce");
  const parentEnv = { PATH: "/opt/evil", HOME: "/Users/me", OPENAI_API_KEY: "sk-x", NODE_OPTIONS: "--inspect", ELECTRON_RUN_AS_NODE: "1", OPENCLAW_STATE_DIR: "/Users/me/.openclaw", LANG: "en_US.UTF-8" };
  const oc = openclawEnv({ runtime, state, gatewayPort: 38789, gatewayToken: "t".repeat(64), platform: "darwin", parentEnv });
  assert.equal(oc.HOME, state.openclawHome);
  assert.equal(oc.OPENCLAW_HOME, state.openclawHome);
  assert.equal(oc.OPENCLAW_STATE_DIR, path.join("/u/Workforce", "openclaw", "state"));
  assert.equal(oc.OPENCLAW_CONFIG_PATH, path.join("/u/Workforce", "openclaw", "state", "openclaw.json"));
  assert.equal(oc.OPENCLAW_WORKSPACE_DIR, path.join("/u/Workforce", "openclaw", "state", "workspace"));
  assert.equal(oc.OPENCLAW_GATEWAY_PORT, "38789");
  assert.equal(oc.OPENCLAW_DISABLE_BONJOUR, "1");
  assert.equal(oc.LANG, "en_US.UTF-8");
  for (const k of ["OPENAI_API_KEY", "NODE_OPTIONS", "ELECTRON_RUN_AS_NODE"]) assert.equal(oc[k], undefined, k);
  assert.ok(oc.PATH.startsWith(`${runtime.nodeBinDir}:`));
  assert.ok(!oc.PATH.includes("/opt/evil"));
  for (const v of Object.values(oc)) assert.ok(!String(v).includes(".openclaw"), v);

  const wf = workforceEnv({ runtime, state, appPort: 31000, gatewayPort: 38789, gatewayToken: "t".repeat(64), platform: "darwin", parentEnv });
  assert.equal(wf.HOSTNAME, "127.0.0.1");
  assert.equal(wf.PORT, "31000");
  assert.equal(wf.OPENCLAW_GATEWAY_URL, "ws://127.0.0.1:38789");
  assert.equal(wf.WORKFORCE_DATA_DIR, path.join("/u/Workforce", "app"));
  assert.equal(wf.WORKFORCE_ALLOWED_HOSTS, "127.0.0.1:31000,localhost:31000");
  assert.equal(wf.NODE_ENV, "production");
  assert.equal(wf.OPENAI_API_KEY, undefined);

  const win = openclawEnv({ runtime: runtimePaths({ isPackaged: true, resourcesPath: "C:\\R", platform: "win32" }), state, gatewayPort: 38789, gatewayToken: "x", platform: "win32", parentEnv: { SystemRoot: "C:\\Windows", USERPROFILE: "C:\\Users\\me" } });
  assert.equal(win.USERPROFILE, state.openclawHome);
  assert.ok(win.PATH.includes("C:\\Windows\\System32"));
});

test("onboarding flags: loopback, env-ref token, nothing interactive or exposed", () => {
  const a = onboardArgs(38789);
  for (const f of ["--non-interactive", "--accept-risk", "--skip-health", "--no-install-daemon", "--skip-channels", "--skip-skills", "--skip-search", "--skip-hooks", "--skip-ui", "--suppress-gateway-token-output"]) assert.ok(a.includes(f), f);
  assert.equal(a[a.indexOf("--gateway-bind") + 1], "loopback");
  assert.equal(a[a.indexOf("--gateway-port") + 1], "38789");
  assert.equal(a[a.indexOf("--gateway-token-ref-env") + 1], "OPENCLAW_GATEWAY_TOKEN");
  assert.equal(a[a.indexOf("--auth-choice") + 1], "skip");
  assert.ok(!a.includes("--gateway-token"));
});

test("parseCliJson tolerates a preamble", () => {
  assert.deepEqual(parseCliJson('warn: something\n{"pending":[],"paired":[]}'), { pending: [], paired: [] });
  assert.throws(() => parseCliJson("nothing"));
});

test("gateway token: 32 random bytes hex, 0600, stable across loads", { skip: process.platform === "win32" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wf-test-"));
  const file = path.join(dir, "secrets", "gateway-token");
  const t1 = loadOrCreateGatewayToken(file);
  assert.match(t1, /^[a-f0-9]{64}$/);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
  assert.equal(loadOrCreateGatewayToken(file), t1);
  fs.writeFileSync(file, "not-a-token");
  assert.throws(() => loadOrCreateGatewayToken(file), /malformed/);
});

test("ports: overrides are exact, reserved ports are refused, busy ports are skipped", async () => {
  for (const p of [18789, 28789, 3000]) assert.ok(NEVER.has(p));
  await assert.rejects(pickPort({ base: 38789, override: 18789 }), /reserved/);
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const busy = srv.address().port;
  try {
    await assert.rejects(pickPort({ base: 40000, override: busy }), /in use/);
    const free = await pickPort({ base: busy, span: 50 });
    assert.notEqual(free, busy);
    assert.ok(free > busy && free < busy + 50);
  } finally {
    srv.close();
  }
});
