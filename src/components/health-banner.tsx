"use client";
import { usePoll } from "./client-api";
import type { RuntimeHealth } from "@/domain/types";

const MESSAGES: Record<string, string> = {
  pairing_required: "Waiting for approval on the OpenClaw Gateway. Docker install: run ./scripts/approve-device.sh workforce on the host. Desktop app: quit and reopen it.",
  offline: "The OpenClaw Gateway is offline. Chats, jobs and work are paused until it is back.",
  auth_failed: "OpenClaw rejected Workforce's credentials. Check OPENCLAW_GATEWAY_TOKEN and pair again.",
  connecting: "Connecting to the OpenClaw Gateway…",
  not_configured: "No Gateway token is configured on the server.",
};

export function HealthBanner() {
  const { data, error } = usePoll<{ runtime: RuntimeHealth }>("/api/health", 10_000);
  const bar = "mx-3 mt-3 rounded-2xl border border-line bg-surface px-4 py-2.5 text-sm md:mx-6";
  if (error) return <div role="status" className={`${bar} text-err`}>Health check failed: {error.message}</div>;
  const rt = data?.runtime;
  if (!rt) return null;
  if (!rt.connected) {
    return (
      <div role="status" className={`${bar} ${rt.connectionState === "connecting" ? "text-muted" : "text-err"}`}>
        {MESSAGES[rt.connectionState] ?? `Gateway state: ${rt.connectionState}`}
        {rt.lastError && <span className="ml-2 font-mono text-xs opacity-80">[{rt.lastError.code}{rt.lastError.detailCode ? `/${rt.lastError.detailCode}` : ""}] {rt.lastError.message}</span>}
      </div>
    );
  }
  if (rt.modelReady === false) {
    return <div role="status" className={`${bar} text-warn`}>The Gateway is connected but has no usable AI model. Add a provider in <a className="underline underline-offset-4" href="/settings#provider">Settings</a>.</div>;
  }
  return null;
}
