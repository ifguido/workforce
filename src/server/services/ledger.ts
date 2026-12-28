// The work ledger: goals, tasks, proposals, decisions, deliverables and events.
// State transitions happen here; the engine (src/server/work/engine.ts) drives runtime turns.
import crypto from "node:crypto";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { db, schema } from "../db";
import { errors } from "../../domain/errors";
import { redact } from "../security/redact";
import { coordinatorRow, getEmployeeRow } from "./employees";
import { getCompany } from "./company";

const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID();

export type Goal = typeof schema.goals.$inferSelect;
export type Task = typeof schema.tasks.$inferSelect;
export type Proposal = typeof schema.proposals.$inferSelect;
export type Deliverable = typeof schema.deliverables.$inferSelect;
export type Decision = typeof schema.decisions.$inferSelect;
export type WorkEvent = typeof schema.events.$inferSelect;

import { CAPS } from "./caps";
export { CAPS };
export const OPEN_TASK = ["proposed", "queued", "running"] as const;

export function recordEvent(type: string, subjectType: string | null, subjectId: string | null, employeeId: string | null, message: string) {
  db().insert(schema.events).values({ id: uid(), at: now(), type, subjectType, subjectId, employeeId, message: redact(message).slice(0, 1000) }).run();
}

export function recordDecision(subjectType: "goal" | "task" | "proposal" | "company", subjectId: string, decision: string, actor: string, note?: string | null) {
  db().insert(schema.decisions).values({ id: uid(), subjectType, subjectId, decision, actor, note: note ? redact(note).slice(0, 2000) : null, createdAt: now() }).run();
}

// ---------- goals ----------

export function getGoal(id: string): Goal {
  const g = db().select().from(schema.goals).where(eq(schema.goals.id, id)).get();
  if (!g) throw errors.notFound("Goal");
  return g;
}

export function listGoals(): Goal[] {
  return db().select().from(schema.goals).orderBy(desc(schema.goals.createdAt)).all();
}

export function createTask(t: Omit<typeof schema.tasks.$inferInsert, "id" | "createdAt" | "updatedAt">): Task {
  const id = uid();
  const ts = now();
  db().insert(schema.tasks).values({ ...t, id, createdAt: ts, updatedAt: ts }).run();
  return db().select().from(schema.tasks).where(eq(schema.tasks.id, id)).get()!;
}

/** Founder sets a goal: the coordinator (Chief of Staff) is asked for a plan right away. */
export function createGoal(input: { title: string; detail: string; origin?: "founder" | "proposal"; proposalId?: string; actor?: string }): Goal {
  const coord = coordinatorRow();
  if (!coord || coord.status !== "ready") throw errors.conflict("Hire a Chief of Staff (or any employee who reports to you) before setting goals");
  const active = db().select().from(schema.goals).where(inArray(schema.goals.status, ["planning", "awaiting_approval", "active", "reviewing"])).all();
  if (active.length >= 5) throw errors.policy("At most 5 goals can be in progress at the same time");
  const dup = active.find((g) => g.title.trim().toLowerCase() === input.title.trim().toLowerCase());
  if (dup) throw errors.conflict("A goal with this title is already in progress", { id: dup.id });
  const id = uid();
  const ts = now();
  db().insert(schema.goals).values({ id, title: input.title, detail: input.detail, origin: input.origin ?? "founder", proposalId: input.proposalId ?? null, coordinatorId: coord.id, status: "planning", createdAt: ts, updatedAt: ts }).run();
  createTask({ goalId: id, proposalId: input.proposalId ?? null, kind: "plan", title: `Plan: ${input.title}`.slice(0, 160), detail: input.detail, assigneeId: coord.id, requesterId: null, status: "queued", position: 0 });
  recordDecision("goal", id, "created", input.actor ?? "founder", input.title);
  recordEvent("goal.created", "goal", id, coord.id, `Goal "${input.title}" given to ${coord.name} for planning`);
  return getGoal(id);
}

export function goalTasks(goalId: string): Task[] {
  return db().select().from(schema.tasks).where(eq(schema.tasks.goalId, goalId)).all().sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt));
}

function setGoal(id: string, patch: Partial<Goal>) {
  db().update(schema.goals).set({ ...patch, updatedAt: now() }).where(eq(schema.goals.id, id)).run();
}
export { setGoal as updateGoalRow };

export function approvePlan(goalId: string, actor = "founder"): Goal {
  const g = getGoal(goalId);
  if (g.status !== "awaiting_approval") throw errors.conflict("This goal has no plan waiting for approval");
  db().update(schema.tasks).set({ status: "queued", updatedAt: now() }).where(and(eq(schema.tasks.goalId, goalId), eq(schema.tasks.status, "proposed"))).run();
  setGoal(goalId, { status: "active" });
  recordDecision("goal", goalId, "plan_approved", actor);
  recordEvent("goal.approved", "goal", goalId, null, `Plan approved for "${g.title}"`);
  return getGoal(goalId);
}

/** Ask the coordinator for a new plan, with the founder's feedback. */
export function replan(goalId: string, feedback: string, actor = "founder"): Goal {
  const g = getGoal(goalId);
  if (!["awaiting_approval", "active", "paused"].includes(g.status)) throw errors.conflict("This goal cannot be re-planned now");
  const open = goalTasks(goalId).filter((t) => t.kind === "work" && (t.status === "proposed" || t.status === "queued"));
  for (const t of open) db().update(schema.tasks).set({ status: "cancelled", blockedReason: "replaced by a new plan", updatedAt: now() }).where(eq(schema.tasks.id, t.id)).run();
  createTask({ goalId, kind: "plan", title: `Re-plan: ${g.title}`.slice(0, 160), detail: `${g.detail}\n\nFounder feedback on the previous plan: ${feedback}`, assigneeId: g.coordinatorId, requesterId: null, status: "queued", position: 0 });
  setGoal(goalId, { status: "planning" });
  recordDecision("goal", goalId, "replan", actor, feedback);
  return getGoal(goalId);
}

export function pauseGoal(goalId: string, actor = "founder"): Goal {
  const g = getGoal(goalId);
  if (!["planning", "awaiting_approval", "active", "reviewing"].includes(g.status)) throw errors.conflict(`Goal is ${g.status}`);
  setGoal(goalId, { status: "paused" });
  recordDecision("goal", goalId, "paused", actor);
  recordEvent("goal.paused", "goal", goalId, null, `Goal "${g.title}" paused; running tasks finish, nothing new starts`);
  return getGoal(goalId);
}

export function resumeGoal(goalId: string, actor = "founder"): Goal {
  const g = getGoal(goalId);
  if (g.status !== "paused") throw errors.conflict("Goal is not paused");
  const tasks = goalTasks(goalId);
  const next = tasks.some((t) => t.kind === "plan" && OPEN_TASK.includes(t.status as never)) ? "planning"
    : tasks.some((t) => t.status === "proposed") ? "awaiting_approval"
    : tasks.some((t) => t.kind === "review" && OPEN_TASK.includes(t.status as never)) ? "reviewing" : "active";
  setGoal(goalId, { status: next });
  recordDecision("goal", goalId, "resumed", actor);
  return getGoal(goalId);
}

// ---------- tasks ----------

export function getTask(id: string): Task {
  const t = db().select().from(schema.tasks).where(eq(schema.tasks.id, id)).get();
  if (!t) throw errors.notFound("Task");
  return t;
}

export function setTask(id: string, patch: Partial<Task>) {
  db().update(schema.tasks).set({ ...patch, updatedAt: now() }).where(eq(schema.tasks.id, id)).run();
}

export function listTasks(filter: { status?: string[]; assigneeId?: string; limit?: number } = {}): Task[] {
  let rows = db().select().from(schema.tasks).orderBy(desc(schema.tasks.updatedAt)).all();
  if (filter.status) rows = rows.filter((t) => filter.status!.includes(t.status));
  if (filter.assigneeId) rows = rows.filter((t) => t.assigneeId === filter.assigneeId);
  return rows.slice(0, filter.limit ?? 200);
}

/** Run a finished task again, optionally with new information from the founder appended to its brief. */
export function retryTask(id: string, actor = "founder", note?: string, opts: { from?: string } = {}): Task {
  const t = getTask(id);
  if (!["failed", "blocked", "needs_review", "cancelled"].includes(t.status)) throw errors.conflict(`Task is ${t.status}`);
  if (t.attempts >= CAPS.attempts) throw errors.policy(`This task already ran ${t.attempts} times`);
  const detail = note ? `${t.detail}\n\nNew information from ${opts.from ?? "the founder"} (attempt ${t.attempts + 1}):\n${note}` : t.detail;
  setTask(id, { status: "queued", blockedReason: null, runId: null, detail });
  if (t.goalId) {
    const g = getGoal(t.goalId);
    if (g.status === "done" || g.status === "failed" || g.status === "needs_input") setGoal(g.id, { status: t.kind === "review" ? "reviewing" : "active", completedAt: null });
  }
  recordDecision("task", id, "retry", actor, note ?? null);
  return getTask(id);
}

/** Mark a task the employee could not finish as accepted anyway, or close a needs-review task. */
export function acceptTask(id: string, actor = "founder"): Task {
  const t = getTask(id);
  if (!["needs_review", "blocked"].includes(t.status)) throw errors.conflict(`Task is ${t.status}`);
  setTask(id, { status: "done", finishedAt: t.finishedAt ?? now() });
  recordDecision("task", id, "accepted", actor);
  return getTask(id);
}

export function deliverablesFor(filter: { taskId?: string; goalId?: string; employeeId?: string; limit?: number } = {}): Deliverable[] {
  let rows = db().select().from(schema.deliverables).orderBy(desc(schema.deliverables.createdAt)).all();
  if (filter.taskId) rows = rows.filter((d) => d.taskId === filter.taskId);
  if (filter.goalId) rows = rows.filter((d) => d.goalId === filter.goalId);
  if (filter.employeeId) rows = rows.filter((d) => d.employeeId === filter.employeeId);
  return rows.slice(0, filter.limit ?? 200);
}

export function addDeliverable(d: Omit<typeof schema.deliverables.$inferInsert, "id" | "createdAt">): Deliverable {
  const id = uid();
  db().insert(schema.deliverables).values({ ...d, contentMd: d.contentMd.slice(0, 60_000), id, createdAt: now() }).run();
  return db().select().from(schema.deliverables).where(eq(schema.deliverables.id, id)).get()!;
}

// ---------- proposals ----------

export function getProposal(id: string): Proposal {
  const p = db().select().from(schema.proposals).where(eq(schema.proposals.id, id)).get();
  if (!p) throw errors.notFound("Proposal");
  return p;
}

export function listProposals(): Proposal[] {
  return db().select().from(schema.proposals).orderBy(desc(schema.proposals.createdAt)).all();
}

/** The report a proposal came from: the deliverable of the task run that raised it, if any. */
export function proposalSource(p: Pick<Proposal, "sourceRunId" | "sourceSessionKey">): { taskId: string; taskTitle: string; goalId: string | null } | null {
  if (!p.sourceRunId) return null;
  const d = db().select().from(schema.deliverables).where(eq(schema.deliverables.runId, p.sourceRunId)).all().pop();
  if (!d?.taskId) return null;
  const t = db().select().from(schema.tasks).where(eq(schema.tasks.id, d.taskId)).get();
  return t ? { taskId: t.id, taskTitle: t.title, goalId: t.goalId } : null;
}

export interface ProposalBody { problem: string; why?: string; impact?: string; needs: Array<{ from: string; what: string }>; validation?: string }

/** Idempotent on sourceKey (runId + block index). Returns null when it already exists or caps hit. */
export function createProposal(input: { sourceKey: string; authorId: string; kind: Proposal["kind"]; title: string; body: ProposalBody; targetEmployeeId?: string | null; sourceSessionKey?: string | null; sourceRunId?: string | null }): Proposal | null {
  if (db().select().from(schema.proposals).where(eq(schema.proposals.sourceKey, input.sourceKey)).get()) return null;
  const openSameTitle = db().select().from(schema.proposals).where(and(eq(schema.proposals.authorId, input.authorId), ne(schema.proposals.status, "rejected"))).all()
    .find((p) => p.title.trim().toLowerCase() === input.title.trim().toLowerCase() && !["done", "validated", "delivered"].includes(p.status));
  if (openSameTitle) return null;
  const id = uid();
  const ts = now();
  const status = input.kind === "recommendation" && input.targetEmployeeId ? "delivered" : "triaging";
  db().insert(schema.proposals).values({
    id, sourceKey: input.sourceKey, authorId: input.authorId, kind: input.kind, title: input.title, bodyJson: JSON.stringify(input.body),
    targetEmployeeId: input.targetEmployeeId ?? null, status, sourceSessionKey: input.sourceSessionKey ?? null, sourceRunId: input.sourceRunId ?? null, createdAt: ts, updatedAt: ts,
  }).run();
  const author = getEmployeeRow(input.authorId);
  recordEvent("proposal.created", "proposal", id, input.authorId, `${author.name} proposed: ${input.title}`);
  return getProposal(id);
}

export function setProposal(id: string, patch: Partial<Proposal>) {
  db().update(schema.proposals).set({ ...patch, updatedAt: now() }).where(eq(schema.proposals.id, id)).run();
}

export function decideProposal(id: string, decision: "approve" | "reject", note: string | undefined, actor = "founder"): Proposal {
  const p = getProposal(id);
  if (!["awaiting_founder", "triaging"].includes(p.status)) throw errors.conflict(`Proposal is ${p.status}`);
  if (decision === "reject") {
    setProposal(id, { status: "rejected" });
    recordDecision("proposal", id, "rejected", actor, note);
    recordEvent("proposal.rejected", "proposal", id, p.authorId, `Proposal "${p.title}" rejected`);
    return getProposal(id);
  }
  const body = JSON.parse(p.bodyJson) as ProposalBody;
  const author = getEmployeeRow(p.authorId);
  const detail = [
    `Initiative proposed by ${author.name} (${author.title}) and approved by the founder.`,
    `Problem: ${body.problem}`, body.why ? `Why it matters: ${body.why}` : "", body.impact ? `Expected impact: ${body.impact}` : "",
    body.needs.length ? `Needs: ${body.needs.map((n) => `${n.from}: ${n.what}`).join("; ")}` : "",
    body.validation ? `Validation: ${body.validation}` : "", note ? `Founder note: ${note}` : "",
  ].filter(Boolean).join("\n");
  const goal = createGoal({ title: p.title, detail, origin: "proposal", proposalId: id, actor });
  setProposal(id, { status: "approved", goalId: goal.id });
  recordDecision("proposal", id, "approved", actor, note);
  return getProposal(id);
}

// ---------- views ----------

export function recentEvents(limit = 100): WorkEvent[] {
  return db().select().from(schema.events).orderBy(desc(schema.events.at)).limit(limit).all();
}

export function recentDecisions(limit = 100): Decision[] {
  return db().select().from(schema.decisions).orderBy(desc(schema.decisions.createdAt)).limit(limit).all();
}

export function approvalMode() {
  return getCompany().profile.approvals;
}
