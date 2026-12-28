"use client";
import { usePoll } from "./client-api";
import { Badge, ErrorNote } from "./ui";
import type { Employee } from "@/domain/types";
import { useComputerAccess } from "./computer-access";

export function ToolsPanel({ employee, colleagues }: { employee: Employee; colleagues: Employee[] }) {
  const { data, error, loading } = usePoll<{ tools: string[]; dangerous: string[] }>(`/api/employees/${employee.id}/tools`, 60000);
  const { data: computer } = useComputerAccess();
  const allowed = colleagues.filter((c) => employee.collaboratorIds.includes(c.id));
  return (
    <div className="grid gap-4 text-sm">
      <p className="text-muted">Read live from the Gateway (<span className="font-mono">tools.effective</span>) for this employee&apos;s main session.</p>
      <ErrorNote error={error} />
      {loading && !data && <p className="text-muted">Loading…</p>}
      {data && (
        <div className="flex flex-wrap gap-2">
          {data.tools.map((t) => <Badge key={t} tone={data.dangerous.includes(t) ? "err" : "fg"}><span className="font-mono">{t}</span></Badge>)}
        </div>
      )}
      {data && data.dangerous.length > 0 && <p className="text-err">Unsafe tools are exposed: {data.dangerous.join(", ")}. Employee is marked degraded.</p>}
      <div>
        <div className="font-medium">May send requests to</div>
        {allowed.length === 0 ? <p className="text-muted">Nobody (sending to any agent is denied).</p> : (
          <ul className="mt-1 list-disc pl-5">{allowed.map((c) => <li key={c.id}>{c.name} <span className="font-mono text-xs text-muted">{c.runtimeAgentId}</span></li>)}</ul>
        )}
      </div>
      {computer?.enabled ? (
        <div className="text-muted"><span className="font-mono">exec</span> runs shell commands on <span className="font-mono">{computer.nodeName}</span> ({computer.connected ? "connected" : "not connected"}), never on the Gateway. Browser, web, messaging channels, automations and sub-agents are denied.</div>
      ) : (
        <div className="text-muted">Shell, files, browser, web, messaging channels, automations and sub-agents are denied by the Gateway policy in this release.</div>
      )}
    </div>
  );
}
