// Cheap state for the app shell (sidebar, home): read from the local ledger only, no runtime calls.
import { ne } from "drizzle-orm";
import { db, schema } from "../db";
import { getCompany, departmentName } from "./company";
import { coordinatorRow } from "./employees";
import { keyOf } from "./org";
import { proposalSource } from "./ledger";
import { requestRewrite } from "./writer";

export function navState() {
  const company = getCompany();
  const rows = db().select().from(schema.employees).where(ne(schema.employees.status, "archived")).all().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const tasks = db().select().from(schema.tasks).all();
  const goals = db().select().from(schema.goals).all();
  const proposals = db().select().from(schema.proposals).all();
  const liveGoals = new Set(goals.filter((g) => ["planning", "awaiting_approval", "active", "reviewing", "paused", "needs_input"].includes(g.status)).map((g) => g.id));
  const attention = needsAttention(goals, tasks, proposals);
  const coord = coordinatorRow();
  // Stuck work is resolved by talking to the coordinator; plans and proposals have buttons on Work.
  const chat = coord ? `/employees/${coord.id}` : undefined;
  const name = (id: string | null) => rows.find((r) => r.id === id)?.name ?? "someone";
  const items = attention.map((a) => {
    const open = chat && (a.kind === "input" || a.kind === "review") ? chat : a.href;
    if (a.kind !== "input" && a.kind !== "review") return { ...a, open };
    // The writer says what the founder has to do, instead of the raw reason a task stopped.
    const stuck = tasks.filter((t) => t.goalId === a.id && t.kind !== "plan" && ["blocked", "needs_review", "failed"].includes(t.status));
    if (!stuck.length) return { ...a, open };
    const source = stuck.map((t) => `- "${t.title}" (${name(t.assigneeId)}) is ${t.status}${t.blockedReason ? `: ${t.blockedReason.slice(0, 1500)}` : ""}`).join("\n");
    const plain = requestRewrite("waiting", source, `goal "${a.title}"`);
    return plain && plain !== "pending" ? { ...a, open, why: plain.ask ?? plain.headline } : { ...a, open };
  });
  return {
    company: { name: company.profile.name, exists: company.exists, goals: company.profile.goals },
    coordinatorId: coord?.id ?? null,
    needsYou: attention.length,
    attention: items.slice(0, 5),
    coordinator: coord ? { id: coord.id, name: coord.name, title: coord.title, status: coord.status, working: tasks.some((t) => t.assigneeId === coord.id && t.status === "running") } : null,
    activeGoals: liveGoals.size,
    employees: rows.map((r) => ({
      id: r.id, orgKey: keyOf(r), name: r.name, title: r.title, status: r.status, department: r.department, departmentName: departmentName(r.department) ?? null,
      working: tasks.some((t) => t.assigneeId === r.id && t.status === "running"),
    })),
  };
}
export type NavState = ReturnType<typeof navState>;

const LIVE = ["planning", "awaiting_approval", "active", "reviewing", "paused", "needs_input"];
const short = (t: string | null | undefined, n = 90) => {
  const x = (t ?? "").replace(/\s+/g, " ").trim();
  return x.length > n ? `${x.slice(0, n - 1)}…` : x;
};

/** Everything waiting for the founder, one entry per decision (a goal with stuck work counts once). */
export function needsAttention(
  goals: Array<typeof schema.goals.$inferSelect>,
  tasks: Array<typeof schema.tasks.$inferSelect>,
  proposals: Array<typeof schema.proposals.$inferSelect>,
) {
  type Item = { kind: "plan" | "proposal" | "input" | "review"; id: string; title: string; why: string; href: string; at: string };
  const out: Item[] = [];
  for (const g of goals.filter((x) => x.status === "awaiting_approval")) out.push({ kind: "plan", id: g.id, title: g.title, why: "Plan waiting for your approval", href: `/work/${g.id}`, at: g.updatedAt });
  for (const p of proposals.filter((x) => x.status === "awaiting_founder")) out.push({ kind: "proposal", id: p.id, title: p.title, why: "Proposal waiting for your decision", href: `/work?proposal=${p.id}`, at: p.createdAt });
  for (const g of goals.filter((x) => LIVE.includes(x.status) && x.status !== "awaiting_approval")) {
    const stuck = tasks.filter((t) => t.goalId === g.id && t.kind !== "plan" && ["blocked", "needs_review", "failed"].includes(t.status));
    if (!stuck.length && g.status !== "needs_input") continue;
    const blocked = stuck.filter((t) => t.status === "blocked");
    const why = stuck.length
      ? `${stuck.length} task${stuck.length === 1 ? "" : "s"} ${blocked.length === stuck.length ? "blocked" : "need you"}${stuck[0].blockedReason ? `: ${short(stuck[0].blockedReason)}` : ""}`
      : "Needs your input to finish";
    out.push({ kind: blocked.length || g.status === "needs_input" ? "input" : "review", id: g.id, title: g.title, why, href: `/work/${g.id}`, at: g.updatedAt });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/** What is waiting for the founder, and what is moving. Local ledger only. */
export function inbox() {
  const rows = db().select().from(schema.employees).all();
  const name = (id: string | null) => rows.find((r) => r.id === id)?.name ?? (id ? "former employee" : "you");
  const tasks = db().select().from(schema.tasks).all();
  const goals = db().select().from(schema.goals).all().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const proposals = db().select().from(schema.proposals).all().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const live = goals.filter((g) => ["planning", "awaiting_approval", "active", "reviewing", "paused", "needs_input"].includes(g.status));
  const liveIds = new Set(live.map((g) => g.id));
  const progress = (id: string) => {
    const work = tasks.filter((t) => t.goalId === id && t.kind === "work");
    return { total: work.length, done: work.filter((t) => t.status === "done").length, running: work.filter((t) => t.status === "running").length, stuck: work.filter((t) => ["blocked", "needs_review", "failed"].includes(t.status)).length };
  };
  return {
    plans: goals.filter((g) => g.status === "awaiting_approval").map((g) => ({ id: g.id, title: g.title, coordinator: name(g.coordinatorId), ...progress(g.id), updatedAt: g.updatedAt })),
    proposals: proposals.filter((p) => p.status === "awaiting_founder").map((p) => {
      const triage = p.triageJson ? (JSON.parse(p.triageJson) as { recommendation?: string; rationale?: string; priority?: string }) : null;
      const body = JSON.parse(p.bodyJson) as { problem?: string; why?: string; impact?: string; needs?: Array<{ from: string; what: string }>; validation?: string };
      const who = rows.find((r) => r.id === p.authorId);
      return { id: p.id, title: p.title, kind: p.kind, priority: p.priority, author: name(p.authorId), authorTitle: who?.title ?? null, body, triage, createdAt: p.createdAt, source: proposalSource(p) };
    }),
    review: tasks.filter((t) => (t.status === "needs_review" || t.status === "failed") && t.goalId && liveIds.has(t.goalId))
      .map((t) => ({ id: t.id, goalId: t.goalId, title: t.title, status: t.status, assignee: name(t.assigneeId), reason: t.blockedReason })),
    blocked: tasks.filter((t) => t.status === "blocked" && t.goalId && liveIds.has(t.goalId))
      .map((t) => ({ id: t.id, goalId: t.goalId, title: t.title, assignee: name(t.assigneeId), reason: t.blockedReason })),
    goals: live.map((g) => ({ id: g.id, title: g.title, status: g.status, origin: g.origin, coordinator: name(g.coordinatorId), ...progress(g.id), updatedAt: g.updatedAt })),
    recentlyDone: goals.filter((g) => g.status === "done").slice(0, 5).map((g) => ({ id: g.id, title: g.title, completedAt: g.completedAt, summary: g.summary })),
  };
}
export type Inbox = ReturnType<typeof inbox>;
