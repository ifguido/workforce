// Persistent, server-only connection to the OpenClaw Gateway using the official
// Node client (@openclaw/gateway-client, pinned to the Gateway release).
//
// Host-owned pieces required by the client (README of 2026.12.21):
//   - Ed25519 device identity (persisted, 0600) — deviceId = sha256(raw public key) hex,
//     matching OpenClaw's own deriveDeviceIdFromPublicKey (dist/infra/device-identity.js).
//   - payload signing + raw public key export.
//   - device-token storage with the optional `expectedToken` condition.
// Nothing here is imported by client components; never expose tokens to the browser.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  GatewayClient,
  type DeviceIdentity,
  type GatewayClientHostDeps,
} from "@openclaw/gateway-client";
import { PROTOCOL_VERSION } from "@openclaw/gateway-protocol/version";
import { redact } from "../security/redact";

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

export type ConnectionState =
  | "idle"
  | "connecting"
  | "online"
  | "pairing_required"
  | "offline"
  | "auth_failed"
  | "stopped";

export interface ConnectionError {
  code: string;
  message: string;
  detailCode?: string;
  requestId?: string;
  recommendedNextStep?: string;
}

export interface GatewayEventFrame {
  event: string;
  payload?: unknown;
  seq?: number;
}

export interface GatewayConnectionOptions {
  url: string;
  sharedToken: string;
  dataDir: string;
  scopes: string[];
  caps?: string[];
  displayName?: string;
  /** Distinct per logical connection so token files never collide. */
  label: string;
  onEvent?: (event: GatewayEventFrame) => void;
  onStateChange?: (state: ConnectionState) => void;
  log?: (level: "debug" | "error", message: string) => void;
}

function rawPublicKeyFromPem(publicKeyPem: string): Buffer {
  const der = crypto.createPublicKey(publicKeyPem).export({ type: "spki", format: "der" });
  if (der.length !== ED25519_SPKI_PREFIX.length + 32 || !der.subarray(0, 12).equals(ED25519_SPKI_PREFIX)) {
    throw new Error("device public key is not a canonical Ed25519 SPKI key");
  }
  return der.subarray(12);
}

export function deriveDeviceId(publicKeyPem: string): string {
  return crypto.createHash("sha256").update(rawPublicKeyFromPem(publicKeyPem)).digest("hex");
}

function ensurePrivateDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    /* best effort on filesystems without POSIX modes */
  }
}

function writeFileAtomic(file: string, content: string) {
  const tmp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmp, content, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export function loadOrCreateDeviceIdentity(dataDir: string): DeviceIdentity {
  const dir = path.join(/*turbopackIgnore: true*/ dataDir, "device");
  ensurePrivateDir(dir);
  const file = path.join(/*turbopackIgnore: true*/ dir, "identity.json");
  if (fs.existsSync(file)) {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as DeviceIdentity;
    if (deriveDeviceId(parsed.publicKeyPem) !== parsed.deviceId) {
      throw new Error("stored device identity is inconsistent (deviceId does not match public key)");
    }
    return parsed;
  }
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const identity: DeviceIdentity = { deviceId: deriveDeviceId(publicKeyPem), publicKeyPem, privateKeyPem };
  // `wx` so two processes racing on first start cannot both create identities.
  try {
    fs.writeFileSync(file, JSON.stringify(identity), { mode: 0o600, flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return loadOrCreateDeviceIdentity(dataDir);
    throw error;
  }
  return identity;
}

interface StoredToken {
  token: string;
  scopes: string[];
}

function tokenFile(dataDir: string, deviceId: string, role: string) {
  return path.join(/*turbopackIgnore: true*/ dataDir, "device", `token-${deviceId.slice(0, 16)}-${role}.json`);
}

function readToken(file: string): StoredToken | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as StoredToken;
  } catch {
    return null;
  }
}

function buildHostDeps(dataDir: string, log: GatewayConnectionOptions["log"]): GatewayClientHostDeps {
  return {
    signDevicePayload: (privateKeyPem, payload) =>
      crypto.sign(null, Buffer.from(payload, "utf8"), crypto.createPrivateKey(privateKeyPem)).toString("base64url"),
    publicKeyRawBase64UrlFromPem: (publicKeyPem) => rawPublicKeyFromPem(publicKeyPem).toString("base64url"),
    loadDeviceAuthToken: ({ deviceId, role }) => {
      const stored = readToken(tokenFile(dataDir, deviceId, role));
      return stored ? { token: stored.token, scopes: stored.scopes } : null;
    },
    storeDeviceAuthToken: ({ deviceId, role, token, scopes, expectedToken, assertCurrent }) => {
      const file = tokenFile(dataDir, deviceId, role);
      const existing = readToken(file);
      // Honor the optional condition documented by the client README.
      if (expectedToken === null && existing) return;
      if (typeof expectedToken === "string" && existing?.token !== expectedToken) return;
      assertCurrent?.();
      writeFileAtomic(file, JSON.stringify({ token, scopes } satisfies StoredToken));
    },
    clearDeviceAuthToken: ({ deviceId, role, expectedToken, assertCurrent }) => {
      const file = tokenFile(dataDir, deviceId, role);
      const existing = readToken(file);
      if (!existing) return;
      if (typeof expectedToken === "string" && existing.token !== expectedToken) return;
      assertCurrent?.();
      fs.rmSync(file, { force: true });
    },
    logDebug: (m) => log?.("debug", redact(m)),
    logError: (m) => log?.("error", redact(m)),
    redactForLog: (m) => redact(m),
  };
}

function readDetails(error: unknown): Record<string, unknown> | undefined {
  const details = (error as { details?: unknown })?.details;
  return details && typeof details === "object" ? (details as Record<string, unknown>) : undefined;
}

export function toConnectionError(error: unknown): ConnectionError {
  const details = readDetails(error);
  const e = error as { code?: string; gatewayCode?: string; message?: string };
  return {
    code: String(e?.gatewayCode ?? e?.code ?? "GATEWAY_ERROR"),
    message: redact(String(e?.message ?? error)),
    detailCode: typeof details?.code === "string" ? details.code : undefined,
    requestId: typeof details?.requestId === "string" ? details.requestId : undefined,
    recommendedNextStep:
      typeof details?.recommendedNextStep === "string" ? details.recommendedNextStep : undefined,
  };
}

export interface HelloSummary {
  protocol?: number;
  serverVersion?: string;
  methods: string[];
  events: string[];
  role?: string;
  scopes: string[];
}

/**
 * One logical Gateway connection (one role/scope set). Reconnect, backoff and
 * request correlation are owned by the official client; this class only tracks
 * observable state for health reporting and exposes a typed request().
 */
export class GatewayConnection {
  readonly identity: DeviceIdentity;
  private client: GatewayClient | null = null;
  private stateValue: ConnectionState = "idle";
  private helloValue: HelloSummary | null = null;
  private lastErrorValue: ConnectionError | null = null;
  private readyWaiters: Array<{ resolve: () => void; reject: (e: Error) => void }> = [];

  constructor(private readonly opts: GatewayConnectionOptions) {
    this.identity = loadOrCreateDeviceIdentity(opts.dataDir);
  }

  get state() {
    return this.stateValue;
  }
  get hello() {
    return this.helloValue;
  }
  get lastError() {
    return this.lastErrorValue;
  }
  get deviceId() {
    return this.identity.deviceId;
  }

  private setState(state: ConnectionState) {
    if (this.stateValue === state) return;
    this.stateValue = state;
    this.opts.onStateChange?.(state);
  }

  start() {
    if (this.client) return;
    this.setState("connecting");
    this.client = new GatewayClient({
      url: this.opts.url,
      token: this.opts.sharedToken,
      clientName: "gateway-client",
      clientDisplayName: this.opts.displayName ?? "Workforce",
      clientVersion: "0.1.0",
      mode: "backend",
      platform: process.platform,
      role: "operator",
      scopes: this.opts.scopes,
      caps: this.opts.caps ?? [],
      minProtocol: PROTOCOL_VERSION,
      maxProtocol: PROTOCOL_VERSION,
      deviceIdentity: this.identity,
      hostDeps: buildHostDeps(this.opts.dataDir, this.opts.log),
      onHelloOk: (hello) => {
        const h = hello as unknown as {
          protocol?: number;
          server?: { version?: string };
          features?: { methods?: string[]; events?: string[] };
          auth?: { role?: string; scopes?: string[] };
        };
        this.helloValue = {
          protocol: h.protocol,
          serverVersion: h.server?.version,
          methods: h.features?.methods ?? [],
          events: h.features?.events ?? [],
          role: h.auth?.role,
          scopes: h.auth?.scopes ?? [],
        };
        this.lastErrorValue = null;
        this.setState("online");
        for (const w of this.readyWaiters.splice(0)) w.resolve();
      },
      onConnectError: (error) => {
        const ce = toConnectionError(error);
        this.lastErrorValue = ce;
        if (ce.detailCode === "PAIRING_REQUIRED" || ce.code === "NOT_PAIRED") this.setState("pairing_required");
        else if (ce.detailCode?.startsWith("AUTH_")) this.setState("auth_failed");
        else this.setState("offline");
      },
      onReconnectPaused: (info) => {
        this.lastErrorValue = {
          code: "RECONNECT_PAUSED",
          message: redact(info.reason),
          detailCode: info.detailCode ?? undefined,
          requestId: this.lastErrorValue?.requestId,
        };
        if (info.detailCode === "PAIRING_REQUIRED") this.setState("pairing_required");
        else if (info.detailCode?.startsWith("AUTH_")) this.setState("auth_failed"); // e.g. AUTH_TOKEN_MISMATCH
        else this.setState("offline");
        for (const w of this.readyWaiters.splice(0)) w.reject(new Error(`gateway reconnect paused: ${info.reason}`));
      },
      onClose: (code, reason) => {
        if (this.stateValue === "online") this.setState("offline");
        this.opts.log?.("debug", `gateway closed ${code} ${redact(reason)}`);
      },
      onEvent: (evt) => this.opts.onEvent?.(evt as GatewayEventFrame),
    });
    this.client.start();
  }

  /** Resolves when hello-ok arrives; rejects after timeout with the last real error. */
  waitReady(timeoutMs = 15_000): Promise<void> {
    if (this.stateValue === "online") return Promise.resolve();
    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject };
      this.readyWaiters.push(waiter);
      setTimeout(() => {
        const i = this.readyWaiters.indexOf(waiter);
        if (i >= 0) {
          this.readyWaiters.splice(i, 1);
          const e = this.lastErrorValue;
          reject(new Error(e ? `${e.code}${e.detailCode ? `/${e.detailCode}` : ""}: ${e.message}` : "gateway connect timeout"));
        }
      }, timeoutMs).unref?.();
    });
  }

  async request<T = Record<string, unknown>>(method: string, params?: unknown, timeoutMs?: number): Promise<T> {
    if (!this.client) throw new Error("gateway connection not started");
    return this.client.request<T>(method, params, timeoutMs ? { timeoutMs } : undefined);
  }

  /** The official client pauses reconnects on PAIRING_REQUIRED/auth errors; restart after approval. */
  async restart() {
    const c = this.client;
    this.client = null;
    await c?.stopAndWait({ timeoutMs: 3_000 }).catch(() => undefined);
    this.stateValue = "idle";
    this.start();
  }

  async stop() {
    const c = this.client;
    this.client = null;
    this.setState("stopped");
    await c?.stopAndWait({ timeoutMs: 3_000 }).catch(() => undefined);
  }
}
