// Founder dashboard: everything here is read from the ledger or the runtime. A number that has
// no source is reported as missing, with the integration that would provide it.
import { eq, inArray, ne } from "drizzle-orm";
import { INTEGRATIONS, type Kpi } from "@workforce/company";
import { db, schema } from "../db";
import { getCompany, departmentName } from "./company";
import { profileOf } from "./employees";
import { recentDecisions, recentEvents } from "./ledger";
import { budgetFor, engineState, usageByAgent } from "../work/engine";

type Row = typeof schema.employees.$inferSelect;

export interface KpiStatus { name: string; target: string; available: boolean; value?: number; note: string }

function workforceMetric(r: Row, metric: string): number {
  const tasks = db().select().from(schema.tasks).where(eq(schema.tasks.assigneeId, r.id)).all();
  switch (metric) {
    case "tasks_completed": return tasks.filter((t) => t.status === "done" && t.kind === "work").length;
    case "deliverables": return db().select().from(schema.deliverables).where(eq(schema.deliverables.employeeId, r.id)).all().length;
    case "proposals_submitted": return db().select().from(schema.proposals).where(eq(schema.proposals.authorId, r.id)).all().length;
    case "proposals_approved": return db().select().from(schema.proposals).where(eq(schema.proposals.authorId, r.id)).all().filter((p) => ["approved", "done", "validated"].includes(p.status)).length;
    case "blocked_tasks": return tasks.filter((t) => t.status === "blocked").length;
    case "goals_completed": return db().select().from(schema.goals).where(eq(schema.goals.coordinatorId, r.id)).all().filter((g) => g.status === "done").length;
    default: return 0;
  }
}

export async function kpisFor(r: Row, usage7d?: Map<string, { tokens: number; cost: number }>): Promise<KpiStatus[]> {
  return (profileOf(r).kpis as Kpi[]).map((k) => {
    if (k.source.kind === "integration") return { name: k.name, target: k.target, available: false, note: `No data yet: connect ${INTEGRATIONS[k.source.integration]}` };
    if (k.source.metric === "tokens_used") {
      const u = usage7d?.get(r.runtimeAgentId);
      return { name: k.name, target: k.target, available: Boolean(usage7d), value: u?.tokens ?? 0, note: "Tokens in the last 7 days (runtime usage)" };
    }
    if (k.source.metric === "delegations") return { name: k.name, target: k.target, available: false, note: "Shown in Activity" };
    return { name: k.name, target: k.target, available: true, value: workforceMetric(r, k.source.metric), note: "All time, from the work ledger" };
  });
}

export async function dashboard() {
  const company = getCompany();
  const rows = db().select().from(schema.employees).where(ne(schema.employees.status, "archived")).all().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  let usageToday: Map<string, { tokens: number; cost: number }> | null = null;
  let usage7d: Map<string, { tokens: number; cost: number }> | null = null;
  let usage30d: Map<string, { tokens: number; cost: number }> | null = null;
  let usageError: string | null = null;
  try {
    [usageToday, usage7d, usage30d] = await Promise.all([usageByAgent("today"), usageByAgent("7d"), usageByAgent("30d")]);
  } catch (e) {
    usageError = e instanceof Error ? e.message : String(e);
  }
  const tasks = db().select().from(schema.tasks).all();
  const running = tasks.filter((t) => t.status === "running");
  const employees = await Promise.all(rows.map(async (r) => {
    const mine = tasks.filter((t) => t.assigneeId === r.id);
    return {
      id: r.id, name: r.name, title: r.title, department: r.department, departmentName: departmentName(r.department), status: r.status,
      working: running.find((t) => t.assigneeId === r.id)?.title ?? null,
      blocked: mine.filter((t) => t.status === "blocked" || t.status === "needs_review").length,
      queued: mine.filter((t) => t.status === "queued").length,
      done: mine.filter((t) => t.status === "done").length,
      tokensToday: usageToday?.get(r.runtimeAgentId)?.tokens ?? null,
      budget: budgetFor(r),
      tokens7d: usage7d?.get(r.runtimeAgentId)?.tokens ?? null,
      cost7d: usage7d?.get(r.runtimeAgentId)?.cost ?? null,
      cost30d: usage30d?.get(r.runtimeAgentId)?.cost ?? null,
      tokens30d: usage30d?.get(r.runtimeAgentId)?.tokens ?? null,
      kpis: await kpisFor(r, usage7d ?? undefined),
    };
  }));
  const byDept = new Map<string, { key: string; name: string; people: number; tokens30d: number; cost30d: number }>();
  for (const e of employees) {
    const key = e.department ?? "unassigned";
    const d = byDept.get(key) ?? { key, name: e.departmentName ?? "Unassigned", people: 0, tokens30d: 0, cost30d: 0 };
    d.people++;
    d.tokens30d += e.tokens30d ?? 0;
    d.cost30d += e.cost30d ?? 0;
    byDept.set(key, d);
  }
  const goals = db().select().from(schema.goals).all().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const proposals = db().select().from(schema.proposals).all().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const deliverables = db().select().from(schema.deliverables).all().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 10);
  const name = (id: string | null) => rows.find((r) => r.id === id)?.name ?? (id ? "former employee" : "you");
  const ids = rows.map((r) => r.runtimeAgentId);
  const sumFor = (m: Map<string, { tokens: number; cost: number }>, k: "tokens" | "cost") => ids.reduce((a, id) => a + (m.get(id)?.[k] ?? 0), 0);
  return {
    company: { name: company.profile.name, exists: company.exists, approvals: company.profile.approvals, goals: company.profile.goals },
    counts: {
      employees: rows.length, working: running.length,
      blocked: tasks.filter((t) => t.status === "blocked" || t.status === "needs_review" || t.status === "failed").length,
      openTasks: tasks.filter((t) => ["proposed", "queued", "running"].includes(t.status)).length,
      doneTasks: tasks.filter((t) => t.status === "done").length,
      activeGoals: goals.filter((g) => ["planning", "awaiting_approval", "active", "reviewing", "paused", "needs_input"].includes(g.status)).length,
      deliverables: db().select().from(schema.deliverables).all().length,
    },
    approvals: {
      plans: goals.filter((g) => g.status === "awaiting_approval").map((g) => ({ id: g.id, title: g.title })),
      proposals: proposals.filter((p) => p.status === "awaiting_founder").map((p) => ({ id: p.id, title: p.title, kind: p.kind, author: name(p.authorId), priority: p.priority })),
      review: tasks.filter((t) => t.status === "needs_review" || t.status === "blocked" || t.status === "failed").slice(0, 10).map((t) => ({ id: t.id, title: t.title, status: t.status, assignee: name(t.assigneeId), reason: t.blockedReason })),
    },
    employees,
    departments: [...byDept.values()],
    usage: {
      available: !usageError,
      error: usageError,
      // Only this company's employees: the Gateway may also run other agents (its own main agent, other apps).
      today: usageToday ? sumFor(usageToday, "tokens") : null,
      tokens30d: usage30d ? sumFor(usage30d, "tokens") : null,
      cost30d: usage30d ? sumFor(usage30d, "cost") : null,
      costNote: "Estimated by OpenClaw at the model's list price. On a subscription plan this is not what you are billed.",
    },
    goals: goals.slice(0, 8).map((g) => ({ id: g.id, title: g.title, status: g.status, origin: g.origin, tasks: tasks.filter((t) => t.goalId === g.id && t.kind === "work").length, done: tasks.filter((t) => t.goalId === g.id && t.kind === "work" && t.status === "done").length, createdAt: g.createdAt })),
    deliverables: deliverables.map((d) => ({ id: d.id, title: d.title, employee: name(d.employeeId), taskId: d.taskId, goalId: d.goalId, structured: d.structured, runId: d.runId, createdAt: d.createdAt })),
    decisions: recentDecisions(12).map((d) => ({ ...d, actorName: d.actor.startsWith("employee:") ? name(d.actor.slice(9)) : d.actor })),
    events: recentEvents(25),
    proposalsOpen: proposals.filter((p) => ["triaging", "awaiting_founder"].includes(p.status)).length,
    engine: engineState(),
    missingIntegrations: missingIntegrations(rows),
  };
}

/** Integrations that KPIs depend on, with who is waiting for each. Workforce connects none of them yet. */
function missingIntegrations(rows: Row[]) {
  const by = new Map<keyof typeof INTEGRATIONS, { kpis: string[]; people: Set<string> }>();
  for (const r of rows) {
    for (const k of profileOf(r).kpis as Kpi[]) {
      if (k.source.kind !== "integration") continue;
      const e = by.get(k.source.integration) ?? { kpis: [], people: new Set<string>() };
      e.kpis.push(`${k.name} (${r.name})`);
      e.people.add(r.name);
      by.set(k.source.integration, e);
    }
  }
  return [...by.entries()].sort((a, b) => b[1].kpis.length - a[1].kpis.length).map(([key, v]) => ({ key, label: INTEGRATIONS[key], kpis: v.kpis, people: [...v.people] }));
}

export function inProgressTaskCount() {
  return db().select().from(schema.tasks).where(inArray(schema.tasks.status, ["queued", "running"])).all().length;
}
