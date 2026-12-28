"use client";
import { useState } from "react";
import { apiFetch, ApiError, usePoll } from "./client-api";
import { Badge, Button, ErrorNote, Mono, PageHeader, Section, statusTone } from "./ui";
import type { RuntimeHealth } from "@/domain/types";
import { ProviderSetup } from "./provider-setup";
import { ComputerAccessPanel, useComputerAccess } from "./computer-access";

type App = { version: string; clientPackageVersion: string; limits: { maxEmployees: number; maxActiveJobs: number; minJobIntervalMs: number } };

export function Settings() {
  const { data, error, refresh } = usePoll<{ runtime: RuntimeHealth; app: App }>("/api/health", 10000);
  const [busy, setBusy] = useState(false);
  const [retryErr, setRetryErr] = useState<ApiError | null>(null);
  const rt = data?.runtime;
  const { data: computer } = useComputerAccess();
  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid gap-4">
        <Section title="Connection" actions={<Button disabled={busy} onClick={async () => { setBusy(true); setRetryErr(null); try { await apiFetch("/api/runtime/retry", { method: "POST", body: {} }); await refresh(); } catch (e) { setRetryErr(e as ApiError); } finally { setBusy(false); } }}>Reconnect</Button>}>
          <ErrorNote error={error ?? retryErr} />
          {rt && (
            <dl className="grid grid-cols-[180px_1fr] gap-y-1.5 text-sm">
              <dt className="text-muted">State</dt><dd><Badge tone={statusTone(rt.connectionState)}>{rt.connectionState}</Badge></dd>
              <dt className="text-muted">OpenClaw Gateway</dt><dd><Mono>{rt.gatewayVersion ?? "—"}</Mono></dd>
              <dt className="text-muted">Protocol</dt><dd><Mono>{rt.protocolVersion ?? "—"}</Mono></dd>
              <dt className="text-muted">Granted scopes</dt><dd><Mono>{rt.scopes.join(", ") || "—"}</Mono></dd>
              <dt className="text-muted">Methods advertised</dt><dd><Mono>{rt.supportedMethods}</Mono></dd>
              <dt className="text-muted">Device</dt><dd><Mono>{rt.deviceIdPrefix ? `${rt.deviceIdPrefix}…` : "—"}</Mono></dd>
              {rt.lastError && <><dt className="text-muted">Last error</dt><dd className="text-err"><Mono>{rt.lastError.code}{rt.lastError.detailCode ? `/${rt.lastError.detailCode}` : ""}</Mono> {rt.lastError.message}</dd></>}
            </dl>
          )}
          {rt?.connectionState === "pairing_required" && (
            <p className="mt-3 text-sm">Approve this installation on the host: <code className="font-mono text-xs">./scripts/approve-device.sh workforce</code>, then press Reconnect.</p>
          )}
        </Section>
        <div id="provider"><Section title="AI provider"><ProviderSetup /></Section></div>
        <div id="computer"><Section title="Computer access"><ComputerAccessPanel /></Section></div>
        <Section title="Workforce">
          {data?.app && (
            <dl className="grid grid-cols-[180px_1fr] gap-y-1.5 text-sm">
              <dt className="text-muted">Version</dt><dd><Mono>{data.app.version}</Mono></dd>
              <dt className="text-muted">Gateway client</dt><dd><Mono>@openclaw/gateway-client {data.app.clientPackageVersion}</Mono></dd>
              <dt className="text-muted">Timezone (browser)</dt><dd><Mono>{Intl.DateTimeFormat().resolvedOptions().timeZone}</Mono></dd>
              <dt className="text-muted">Limits</dt><dd>{data.app.limits.maxEmployees} employees · {data.app.limits.maxActiveJobs} active jobs · min interval {data.app.limits.minJobIntervalMs / 60000} min</dd>
              <dt className="text-muted">Tools policy</dt><dd>{computer?.enabled ? `Colleagues, plus shell commands on ${computer.nodeName ?? "this computer"}. No web, messaging, browser or sub-agents.` : "Restricted: colleagues only. No shell, files, web, messaging, browser or sub-agents."}</dd>
            </dl>
          )}
        </Section>
      </div>
    </>
  );
}
