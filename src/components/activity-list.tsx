"use client";
import Link from "next/link";
import { usePoll } from "./client-api";
import { Badge, Empty, ErrorNote, Mono, fmtTime, statusTone } from "./ui";
import type { ActivityItem, Employee } from "@/domain/types";

export function ActivityList({ employeeId }: { employeeId?: string }) {
  const { data, error, loading } = usePoll<{ items: ActivityItem[] }>("/api/activity", 15000);
  const emps = usePoll<{ employees: Employee[] }>("/api/employees?includeArchived=1", 60000);
  const byId = new Map((emps.data?.employees ?? []).map((e) => [e.id, e]));
  const byAgent = new Map((emps.data?.employees ?? []).map((e) => [e.runtimeAgentId, e]));
  const name = (agentId?: string, id?: string) => (id && byId.get(id)?.name) || (agentId && byAgent.get(agentId)?.name) || agentId || "unknown";
  const items = (data?.items ?? []).filter((i) => {
    if (!employeeId) return true;
    if (i.kind === "run") return i.run.employeeId === employeeId;
    if (i.kind === "delegation") return i.delegation.fromEmployeeId === employeeId || i.delegation.toEmployeeId === employeeId;
    return i.op.entityId === employeeId;
  });
  return (
    <div className="grid gap-3">
      <ErrorNote error={error} />
      {loading && !data && <p className="text-sm text-muted">Reading run history and transcripts from the Gateway…</p>}
      {data && items.length === 0 && <Empty>No activity recorded yet.</Empty>}
      <ul className="grid gap-2">
        {items.map((i, idx) => (
          <li key={idx} className="min-w-0 rounded-2xl border border-line bg-surface p-4 text-sm [overflow-wrap:anywhere]">
            {i.kind === "run" && (
              <div className="grid gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="fg">job run</Badge>
                  <span className="font-medium">{i.run.jobName ?? i.run.jobId}</span>
                  <span className="text-muted">by {name(i.run.runtimeAgentId, i.run.employeeId)}</span>
                  <Badge tone={statusTone(i.run.status)}>runtime: {i.run.status}</Badge>
                  <Badge tone={i.run.outcome === "delivered" ? "ok" : i.run.outcome === "blocked" ? "err" : "muted"}>outcome: {i.run.outcome === "unknown" ? "not reported" : i.run.outcome}</Badge>
                  <span className="text-muted">{fmtTime(i.at)}</span>
                </div>
                {i.run.summary && <p className="line-clamp-3 whitespace-pre-wrap text-muted">{i.run.summary}</p>}
                {i.run.error && <p className="text-err">{i.run.error.message}</p>}
                <Mono>run {i.run.runtimeRunId}</Mono>
              </div>
            )}
            {i.kind === "delegation" && (
              <div className="grid gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="fg">delegation</Badge>
                  <span className="font-medium">{name(i.delegation.fromAgentId, i.delegation.fromEmployeeId)} → {name(i.delegation.toAgentId, i.delegation.toEmployeeId)}</span>
                  <Badge tone={i.delegation.status === "ok" ? "ok" : statusTone(i.delegation.status)}>{i.delegation.status}</Badge>
                  <span className="text-muted">{fmtTime(i.at)}</span>
                  {i.delegation.fromEmployeeId && <Link className="underline" href={`/employees/${i.delegation.fromEmployeeId}`}>open conversation</Link>}
                </div>
                <p className="whitespace-pre-wrap"><span className="text-muted">Request:</span> {i.delegation.message}</p>
                {i.delegation.reply && <p className="whitespace-pre-wrap"><span className="text-muted">{i.delegation.status === "ok" ? "Reply:" : "Runtime result:"}</span> {i.delegation.reply}</p>}
                <Mono>evidence: sessions_send tool result{i.delegation.runId ? ` · run ${i.delegation.runId}` : ""}{i.delegation.targetSessionKey ? ` · target ${i.delegation.targetSessionKey}` : ""}</Mono>
              </div>
            )}
            {i.kind === "operation" && (
              <div className="flex flex-wrap items-center gap-2">
                <Badge>change</Badge>
                <span className="font-mono text-xs">{i.op.kind}</span>
                <Badge tone={statusTone(i.op.state === "succeeded" ? "ok" : i.op.state)}>{i.op.state}</Badge>
                {i.op.entityId && <span className="text-muted">{name(undefined, i.op.entityId) !== "unknown" ? name(undefined, i.op.entityId) : <Mono>{i.op.entityId}</Mono>}</span>}
                <span className="text-muted">{fmtTime(i.at)}</span>
                {i.op.safeError && <span className="text-err">{i.op.safeError}</span>}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
