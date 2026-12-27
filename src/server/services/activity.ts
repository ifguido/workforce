import { runtime } from "../runtime/openclaw-adapter";
import type { ActivityItem, Delegation } from "../../domain/types";
export type { ActivityItem };
import { extractInboundRequests, extractOutgoingDelegations, type RawMessage } from "../runtime/normalize";
import { listEmployees, employeeByAgentId } from "./employees";
import { listRuns } from "./jobs";
import { recentOperations } from "./operations";

type SessionRow = { key?: string; sessionKey?: string };

async function agentSessions(agentId: string): Promise<string[]> {
  const res = await runtime().call<{ sessions?: SessionRow[] }>("sessions.list", { agentId, limit: 50 });
  return (res.sessions ?? []).map((s) => String(s.key ?? s.sessionKey ?? "")).filter(Boolean);
}

async function history(agentId: string, sessionKey: string): Promise<RawMessage[]> {
  const h = await runtime().call<{ messages?: RawMessage[] }>("chat.history", { sessionKey, agentId, limit: 300, maxChars: 50_000 });
  return h.messages ?? [];
}

/**
 * Delegations as evidenced by the runtime: the requester's sessions_send tool call + result,
 * matched with the target's inbound inter-session turn when visible. Nothing is inferred
 * from model prose.
 */
export async function listDelegations(): Promise<Delegation[]> {
  const out: Delegation[] = [];
  for (const e of listEmployees(true)) {
    let keys: string[] = [];
    try {
      keys = await agentSessions(e.runtimeAgentId);
    } catch {
      continue;
    }
    for (const key of keys) {
      const msgs = await history(e.runtimeAgentId, key).catch(() => [] as RawMessage[]);
      for (const d of extractOutgoingDelegations(e.runtimeAgentId, msgs)) {
        const target = employeeByAgentId(d.toAgentId);
        out.push({ ...d, fromEmployeeId: e.id, toEmployeeId: target?.id });
      }
    }
  }
  return out.sort((a, b) => (b.observedAt ?? "").localeCompare(a.observedAt ?? ""));
}

export async function inboundRequests(agentId: string) {
  const keys = await agentSessions(agentId);
  const all = [];
  for (const k of keys) all.push(...extractInboundRequests(await history(agentId, k).catch(() => [] as RawMessage[])).map((x) => ({ ...x, sessionKey: k })));
  return all;
}

export async function activityFeed(): Promise<ActivityItem[]> {
  const [runs, delegations] = await Promise.all([listRuns({ limit: 100 }), listDelegations()]);
  const ops = recentOperations(50).map((o) => ({ kind: "operation" as const, at: o.updatedAt, op: { kind: o.kind, state: o.state, entityId: o.entityId, safeError: o.safeError } }));
  const items: ActivityItem[] = [
    ...runs.map((run) => ({ kind: "run" as const, at: run.finishedAt ?? run.startedAt, run })),
    ...delegations.map((delegation) => ({ kind: "delegation" as const, at: delegation.observedAt, delegation })),
    ...ops,
  ];
  return items.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? "")).slice(0, 200);
}
