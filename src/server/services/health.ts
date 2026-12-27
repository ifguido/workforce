import { runtime } from "../runtime/openclaw-adapter";
import { serverConfig } from "../config";
import type { ProviderMode, RuntimeHealth } from "../../domain/types";
import { AppError } from "../../domain/errors";

type AuthStatus = { providers?: Array<{ provider: string; status?: string; profiles?: Array<{ type?: string; status?: string }> }> };
type ModelsList = { models?: Array<{ id: string; provider: string; tags?: string[]; available?: boolean }> };

function providerMode(a: AuthStatus): ProviderMode {
  const types = (a.providers ?? []).flatMap((p) => (p.profiles ?? []).filter((x) => x.status === "ok").map((x) => x.type));
  if (types.includes("api_key")) return "api";
  if (types.includes("oauth") || types.includes("token")) return "subscription";
  return "unknown";
}

export async function health(): Promise<RuntimeHealth> {
  const t = new Date().toISOString();
  let rt;
  try {
    rt = runtime();
  } catch (e) {
    const err = e as AppError;
    return { connected: false, connectionState: "not_configured", providerMode: "unknown", modelReady: "unknown", supportedMethods: 0, scopes: [], lastError: { code: err.code ?? "ERROR", message: err.message }, lastCheckedAt: t };
  }
  const { admin } = rt.connections();
  await rt.retryIfPaused();
  if (admin.state === "connecting" || admin.state === "idle") await admin.waitReady(3_000).catch(() => undefined);
  const base: RuntimeHealth = {
    connected: admin.state === "online",
    connectionState: admin.state,
    gatewayVersion: admin.hello?.serverVersion,
    protocolVersion: admin.hello?.protocol,
    providerMode: "unknown",
    modelReady: "unknown",
    supportedMethods: admin.hello?.methods.length ?? 0,
    scopes: admin.hello?.scopes ?? [],
    lastError: admin.lastError ? { code: admin.lastError.code, message: admin.lastError.message, detailCode: admin.lastError.detailCode, requestId: admin.lastError.requestId } : undefined,
    deviceIdPrefix: admin.deviceId?.slice(0, 12),
    lastCheckedAt: t,
  };
  if (!base.connected) return base;
  try {
    const [models, auth] = await Promise.all([
      rt.call<ModelsList>("models.list", { view: "configured" }),
      rt.call<AuthStatus>("models.authStatus", {}),
    ]);
    const def = (models.models ?? []).find((m) => m.tags?.includes("default")) ?? models.models?.[0];
    base.defaultModel = def ? `${def.provider}/${def.id}` : undefined;
    base.modelReady = Boolean(def && def.available !== false && (auth.providers ?? []).some((p) => p.provider === def.provider && p.status === "ok"));
    base.providerMode = providerMode(auth);
  } catch (e) {
    base.lastError = { code: (e as AppError).code ?? "ERROR", message: (e as Error).message };
  }
  return base;
}

export function appInfo() {
  const c = serverConfig();
  return { version: c.version, clientPackageVersion: c.clientPackageVersion, limits: c.limits };
}
