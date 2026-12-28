// Server-only OpenClaw adapter. A CLOSED set of typed Gateway methods; there is no
// generic RPC passthrough. Outgoing params are validated with the official AJV
// validators from @openclaw/gateway-protocol (same release as the Gateway).
import * as protocol from "@openclaw/gateway-protocol";
import { GatewayConnection, type ConnectionState, type GatewayEventFrame } from "./gateway-connection";
import { serverConfig } from "../config";
import { AppError, errors } from "../../domain/errors";
import { redact } from "../security/redact";

type Validator = ((v: unknown) => boolean) & { errors?: Array<{ instancePath?: string; message?: string }> | null };

const READ_WRITE = ["operator.read", "operator.write"];
const ADMIN = ["operator.read", "operator.write", "operator.admin"];

// method → [connection, validator export name]
const METHODS = {
  "agents.list": ["ops", "validateAgentsListParams"],
  "agents.create": ["admin", "validateAgentsCreateParams"],
  "agents.update": ["admin", "validateAgentsUpdateParams"],
  "agents.delete": ["admin", "validateAgentsDeleteParams"],
  "agents.files.get": ["ops", "validateAgentsFilesGetParams"],
  "agents.files.set": ["admin", "validateAgentsFilesSetParams"],
  "models.list": ["ops", "validateModelsListParams"],
  "models.authStatus": ["ops", "validateModelsAuthStatusParams"],
  "sessions.create": ["ops", "validateSessionsCreateParams"],
  "sessions.delete": ["admin", "validateSessionsDeleteParams"],
  "sessions.list": ["ops", "validateSessionsListParams"],
  "sessions.usage": ["ops", "validateSessionsUsageParams"],
  "tools.effective": ["ops", "validateToolsEffectiveParams"],
  "chat.send": ["ops", "validateChatSendParams"],
  "chat.history": ["ops", "validateChatHistoryParams"],
  "chat.abort": ["ops", "validateChatAbortParams"],
  "chat.inject": ["admin", "validateChatInjectParams"],
  // Stores a provider API key in OpenClaw's own auth store (credential mutation: admin).
  "models.authSetApiKey": ["admin", "validateModelsAuthSetApiKeyParams"],
  "cron.list": ["ops", "validateCronListParams"],
  "cron.add": ["admin", "validateCronAddParams"],
  "cron.update": ["admin", "validateCronUpdateParams"],
  "cron.remove": ["admin", "validateCronRemoveParams"],
  "cron.run": ["admin", "validateCronRunParams"],
  "cron.runs": ["ops", "validateCronRunsParams"],
  "config.get": ["admin", "validateConfigGetParams"],
  "config.patch": ["admin", "validateConfigPatchParams"],
  // Read-only: is the computer-access node host connected (scripts/enable-computer-access.sh).
  "node.list": ["ops", "validateNodeListParams"],
} as const;
export type RuntimeMethod = keyof typeof METHODS;

type Listener = (event: GatewayEventFrame) => void;

class OpenClawRuntime {
  private ops: GatewayConnection;
  private admin: GatewayConnection;
  private listeners = new Set<Listener>();

  constructor() {
    const cfg = serverConfig();
    if (!cfg.gatewayToken) throw new AppError(503, "RUNTIME_NOT_CONFIGURED", "OPENCLAW_GATEWAY_TOKEN is not configured on the server", false);
    const common = {
      url: cfg.gatewayUrl,
      sharedToken: cfg.gatewayToken,
      dataDir: cfg.dataDir,
      displayName: "Workforce",
      log: (level: "debug" | "error", m: string) => {
        if (level === "error") console.error(`[openclaw] ${m}`);
      },
    };
    // Two connections, one paired device. `ops` cannot call admin methods even if
    // a bug routed one there; `admin` is used only for the methods mapped above.
    this.ops = new GatewayConnection({
      ...common, label: "ops", scopes: READ_WRITE, caps: ["tool-events"],
      onEvent: (e) => this.listeners.forEach((l) => l(e)),
    });
    // Admin first: on a fresh device it is the only connection that raises a pairing
    // request (read/write/admin). `ops` starts once admin is online and reuses the
    // approved device token with a narrower scope set, so requests never supersede each other.
    this.admin = new GatewayConnection({
      ...common, label: "admin", scopes: ADMIN,
      onStateChange: (state) => {
        if (state === "online") this.ops.start();
      },
    });
    this.admin.start();
  }

  onEvent(l: Listener) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  connections() {
    return { ops: this.ops, admin: this.admin };
  }

  private lastRetry = 0;
  /** Re-attempt a paused connection (e.g. right after the operator approves pairing). Rate-limited. */
  async retryIfPaused() {
    const paused = (c: GatewayConnection) => c.state === "pairing_required" || c.state === "auth_failed";
    if (!paused(this.admin) && !paused(this.ops)) return;
    if (Date.now() - this.lastRetry < 10_000) return;
    this.lastRetry = Date.now();
    if (paused(this.admin)) await this.admin.restart();
    else if (paused(this.ops)) await this.ops.restart();
  }

  async call<T = Record<string, unknown>>(method: RuntimeMethod, params: Record<string, unknown>, timeoutMs = 30_000): Promise<T> {
    const [which, validatorName] = METHODS[method];
    const validator = (protocol as unknown as Record<string, Validator>)[validatorName];
    if (typeof validator === "function" && !validator(params)) {
      const detail = (validator.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message}`).join("; ");
      throw new AppError(500, "RUNTIME_SCHEMA_MISMATCH", `Request for ${method} does not match the pinned protocol schema`, false, { detail });
    }
    const conn = which === "admin" ? this.admin : this.ops;
    if (conn.state !== "online") {
      try {
        // Only wait long while a connection attempt is genuinely in progress; a known
        // offline/paused Gateway fails fast so the UI can show the real error.
        await conn.waitReady(conn.state === "connecting" || conn.state === "idle" ? 8_000 : 1_500);
      } catch {
        throw offlineError(conn.state, conn.lastError);
      }
    }
    try {
      return await conn.request<T>(method, params, timeoutMs);
    } catch (e) {
      throw mapRuntimeError(method, e);
    }
  }
}

function offlineError(state: ConnectionState, last: GatewayConnection["lastError"]) {
  if (state === "pairing_required") {
    return new AppError(503, "PAIRING_REQUIRED", "Workforce is not yet approved on the OpenClaw Gateway. Run ./scripts/approve-device.sh workforce", true, { requestId: last?.requestId });
  }
  return errors.runtimeOffline(`OpenClaw Gateway is ${state}`, last ? { code: last.code, detailCode: last.detailCode } : undefined);
}

export function mapRuntimeError(method: string, e: unknown): AppError {
  if (e instanceof AppError) return e;
  const err = e as { code?: string; gatewayCode?: string; message?: string; details?: Record<string, unknown>; retryable?: boolean; retryAfterMs?: number };
  const code = String(err.gatewayCode ?? err.code ?? "RUNTIME_ERROR");
  const message = redact(String(err.message ?? e));
  const details: Record<string, unknown> = { method };
  if (err.details && typeof err.details === "object") {
    for (const k of ["type", "reason", "code", "currentHash"]) if (k in err.details) details[k] = err.details[k];
  }
  if (code === "CLIENT_TIMEOUT") return new AppError(504, "RUNTIME_TIMEOUT", `${method} timed out; outcome unknown — reconcile before retrying`, false, details);
  if (details.type === "agent_file_conflict") return errors.conflict("Instructions were changed outside Workforce; reload before saving", details);
  if (code === "INVALID_REQUEST") return new AppError(422, "RUNTIME_REJECTED", message, false, details);
  if (code === "FORBIDDEN" || /missing scope/i.test(message)) return new AppError(403, "RUNTIME_FORBIDDEN", message, false, details);
  if (code === "UNAVAILABLE") return new AppError(503, "RUNTIME_UNAVAILABLE", message, true, { ...details, retryAfterMs: err.retryAfterMs });
  if (code === "NOT_FOUND") return errors.notFound(method);
  return new AppError(502, code, message, Boolean(err.retryable), details);
}

const g = globalThis as unknown as { __workforceRuntime?: OpenClawRuntime };
export function runtime(): OpenClawRuntime {
  if (!g.__workforceRuntime) g.__workforceRuntime = new OpenClawRuntime();
  return g.__workforceRuntime;
}
