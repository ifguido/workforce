// Org chart: the company file (draft) ↔ live employees. Preview shows exactly what applying
// will do; apply provisions real OpenClaw agents in batch and records every step.
import { eq, ne } from "drizzle-orm";
import {
  LIMITS, parseCompanyDoc, roleByKey, slugKey, type CompanyDoc, type EmployeeSpec, type JobTemplate,
} from "@workforce/company";
import { db, schema } from "../db";
import { errors } from "../../domain/errors";
import { presetToSchedule } from "../../domain/presets";
import { getCompany, saveCompany } from "./company";
import {
  archiveEmployee, createEmployee, ensureRuntimeAgent, getEmployeeRow, listEmployees, profileOf, provision,
  reconcileDelegationPolicy, rewriteAllInstructions,
} from "./employees";
import { createJob, pauseJobsForAgent } from "./jobs";
import { logOperation, finishOperation } from "./operations";
import { recordEvent, recordDecision } from "./ledger";
import { runtime } from "../runtime/openclaw-adapter";

type Row = typeof schema.employees.$inferSelect;
const DRAFT_KEY = "org.draft";

export const keyOf = (r: Row) => r.orgKey ?? r.runtimeAgentId;

function collaboratorIds(id: string): string[] {
  return db().select().from(schema.collaborations).where(eq(schema.collaborations.fromEmployeeId, id)).all().map((c) => c.toEmployeeId);
}

/** The live company expressed as a company file. */
export function liveDoc(): CompanyDoc {
  const c = getCompany();
  const rows = db().select().from(schema.employees).where(ne(schema.employees.status, "archived")).all().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const idToKey = new Map(rows.map((r) => [r.id, keyOf(r)]));
  const departments = [...c.departments];
  const employees: EmployeeSpec[] = rows.map((r) => {
    const p = profileOf(r);
    const dept = r.department ?? roleByKey(r.roleKey ?? "")?.department ?? "leadership";
    if (!departments.some((d) => d.key === dept)) departments.push({ key: dept, name: dept.replace(/-/g, " ").replace(/^./, (x) => x.toUpperCase()) });
    return {
      key: keyOf(r), name: r.name, roleKey: r.roleKey ?? "custom", title: r.title, department: dept,
      reportsTo: r.managerId ? idToKey.get(r.managerId) ?? null : null,
      mission: r.mission.slice(0, 800), responsibilities: p.responsibilities, kpis: p.kpis,
      collaborators: collaboratorIds(r.id).map((id) => idToKey.get(id)).filter((k): k is string => Boolean(k)),
      dailyTokenBudget: p.dailyTokenBudget, jobs: [],
    };
  });
  return { format: "workforce.company", version: 1, company: c.profile, departments, employees };
}

export function getDraft(): CompanyDoc | null {
  const r = db().select().from(schema.settings).where(eq(schema.settings.key, DRAFT_KEY)).get();
  if (!r) return null;
  const p = parseCompanyDoc(JSON.parse(r.valueJson));
  return p.ok ? p.doc : null;
}

export function saveDraft(input: unknown): CompanyDoc {
  const p = parseCompanyDoc(input);
  if (!p.ok) throw errors.validation("The company file is not valid", { issues: p.errors });
  const valueJson = JSON.stringify(p.doc);
  db().insert(schema.settings).values({ key: DRAFT_KEY, valueJson }).onConflictDoUpdate({ target: schema.settings.key, set: { valueJson } }).run();
  return p.doc;
}

export function discardDraft() {
  db().delete(schema.settings).where(eq(schema.settings.key, DRAFT_KEY)).run();
}

export interface ApplyPlan {
  profileChanged: boolean;
  create: Array<{ key: string; name: string; title: string; jobs: number }>;
  update: Array<{ key: string; name: string; changes: string[] }>;
  archive: Array<{ id: string; name: string; title: string }>;
  unchanged: number;
  total: number;
}

function changesFor(spec: EmployeeSpec, r: Row, keyToId: Map<string, string>): string[] {
  const out: string[] = [];
  const p = profileOf(r);
  if (spec.name !== r.name) out.push("name");
  if (spec.title !== r.title) out.push("title");
  if (spec.mission !== r.mission.slice(0, 800)) out.push("mission");
  if ((spec.roleKey === "custom" ? null : spec.roleKey) !== (r.roleKey ?? null)) out.push("role");
  if (spec.department !== (r.department ?? roleByKey(r.roleKey ?? "")?.department ?? "leadership")) out.push("department");
  if ((spec.reportsTo ? keyToId.get(spec.reportsTo) ?? null : null) !== (r.managerId ?? null)) out.push("reports to");
  const want = spec.collaborators.map((k) => keyToId.get(k)).filter(Boolean).sort().join(",");
  if (want !== collaboratorIds(r.id).sort().join(",")) out.push("collaborators");
  if (JSON.stringify(spec.responsibilities) !== JSON.stringify(p.responsibilities)) out.push("responsibilities");
  if (JSON.stringify(spec.kpis) !== JSON.stringify(p.kpis)) out.push("KPIs");
  if ((spec.dailyTokenBudget ?? null) !== (p.dailyTokenBudget ?? null)) out.push("budget");
  return out;
}

export function planApply(doc: CompanyDoc): ApplyPlan {
  const p = parseCompanyDoc(doc);
  if (!p.ok) throw errors.validation("The company file is not valid", { issues: p.errors });
  if (doc.employees.length > LIMITS.maxEmployees) throw errors.policy(`At most ${LIMITS.maxEmployees} employees`);
  const rows = db().select().from(schema.employees).where(ne(schema.employees.status, "archived")).all();
  const byKey = new Map(rows.map((r) => [keyOf(r), r]));
  const keyToId = new Map(rows.map((r) => [keyOf(r), r.id]));
  const plan: ApplyPlan = { profileChanged: JSON.stringify(getCompany().profile) !== JSON.stringify(doc.company), create: [], update: [], archive: [], unchanged: 0, total: doc.employees.length };
  for (const spec of doc.employees) {
    const r = byKey.get(spec.key);
    if (!r) plan.create.push({ key: spec.key, name: spec.name, title: spec.title, jobs: spec.jobs.length });
    else {
      const ch = changesFor(spec, r, keyToId);
      if (ch.length) plan.update.push({ key: spec.key, name: spec.name, changes: ch });
      else plan.unchanged++;
    }
  }
  const keys = new Set(doc.employees.map((e) => e.key));
  for (const r of rows) if (!keys.has(keyOf(r))) plan.archive.push({ id: r.id, name: r.name, title: r.title });
  return plan;
}

// ---------- apply (background, one at a time) ----------

export interface ApplyProgress {
  id: string;
  state: "running" | "succeeded" | "failed";
  step: string;
  done: number;
  total: number;
  log: string[];
  error?: string;
  startedAt: string;
  finishedAt?: string;
}

const g = globalThis as unknown as { __wfApply?: ApplyProgress };
export const applyProgress = () => g.__wfApply ?? null;

export function startApply(doc: CompanyDoc, opts: { archiveRemoved: boolean }): ApplyProgress {
  if (g.__wfApply?.state === "running") throw errors.conflict("An org change is already being applied");
  const plan = planApply(doc);
  if (plan.archive.length && !opts.archiveRemoved) throw errors.validation("Confirm archiving the employees removed from the org chart", { archive: plan.archive.map((a) => a.name) });
  const id = logOperation("company.apply", null);
  const prog: ApplyProgress = { id, state: "running", step: "starting", done: 0, total: plan.create.length * 3 + plan.update.length + plan.archive.length + 2, log: [], startedAt: new Date().toISOString() };
  g.__wfApply = prog;
  void runApply(doc, plan, prog).then(
    () => { prog.state = "succeeded"; prog.step = "done"; prog.finishedAt = new Date().toISOString(); finishOperation(id, "succeeded"); },
    (e) => { prog.state = "failed"; prog.error = e instanceof Error ? e.message : String(e); prog.finishedAt = new Date().toISOString(); finishOperation(id, "failed", prog.error); },
  );
  return prog;
}

async function runApply(doc: CompanyDoc, plan: ApplyPlan, prog: ApplyProgress) {
  const say = (s: string) => { prog.step = s; prog.log.push(s); };
  const tick = () => { prog.done = Math.min(prog.total, prog.done + 1); };

  say("Saving company profile");
  saveCompany(doc.company, doc.departments);
  recordDecision("company", "1", "org_applied", "founder", `${plan.create.length} hired, ${plan.update.length} updated, ${plan.archive.length} archived`);

  // 1. archive removed employees first (frees names).
  for (const a of plan.archive) {
    say(`Archiving ${a.name}`);
    await archiveEmployee(a.id, pauseJobsForAgent);
    recordEvent("employee.archived", "employee", a.id, a.id, `${a.name} archived (removed from org chart)`);
    tick();
  }

  // 2. create local rows for new hires (no runtime calls besides id reservation).
  const rows = () => db().select().from(schema.employees).where(ne(schema.employees.status, "archived")).all();
  const keyToId = new Map(rows().map((r) => [keyOf(r), r.id]));
  const created: Array<{ id: string; spec: EmployeeSpec }> = [];
  for (const spec of doc.employees.filter((x: EmployeeSpec) => plan.create.some((c) => c.key === x.key))) {
    say(`Hiring ${spec.name} (${spec.title})`);
    const e = await createEmployee({
      name: spec.name, title: spec.title, mission: spec.mission || roleByKey(spec.roleKey)?.mission || spec.title,
      collaboratorIds: [], toolGrantIds: ["colleagues"], roleKey: spec.roleKey === "custom" ? undefined : spec.roleKey,
      department: spec.department, responsibilities: spec.responsibilities, dailyTokenBudget: spec.dailyTokenBudget,
    }, { orgKey: spec.key, kpis: spec.kpis, defer: true });
    keyToId.set(spec.key, e.id);
    created.push({ id: e.id, spec });
    tick();
  }

  // 3. reporting lines, collaborators and profile fields for everyone in the file.
  say("Updating reporting lines and collaboration");
  const t = new Date().toISOString();
  const renamed: string[] = [];
  db().transaction((tx) => {
    for (const spec of doc.employees) {
      const id = keyToId.get(spec.key);
      if (!id) continue;
      const before = tx.select().from(schema.employees).where(eq(schema.employees.id, id)).get();
      if (before && before.name !== spec.name) renamed.push(id);
      tx.update(schema.employees).set({
        name: spec.name, title: spec.title, mission: spec.mission || before?.mission || spec.title,
        roleKey: spec.roleKey === "custom" ? before?.roleKey ?? null : spec.roleKey, department: spec.department, orgKey: spec.key,
        managerId: spec.reportsTo ? keyToId.get(spec.reportsTo) ?? null : null,
        profileJson: JSON.stringify({ responsibilities: spec.responsibilities, kpis: spec.kpis, dailyTokenBudget: spec.dailyTokenBudget }),
        updatedAt: t,
      }).where(eq(schema.employees.id, id)).run();
      tx.delete(schema.collaborations).where(eq(schema.collaborations.fromEmployeeId, id)).run();
      for (const k of new Set(spec.collaborators)) {
        const to = keyToId.get(k);
        if (to && to !== id) tx.insert(schema.collaborations).values({ fromEmployeeId: id, toEmployeeId: to }).run();
      }
    }
  });
  for (const id of renamed) {
    const r = getEmployeeRow(id);
    if (r.status !== "provisioning") await runtime().call("agents.update", { agentId: r.runtimeAgentId, name: r.name });
  }
  for (const u of plan.update) recordEvent("employee.updated", "employee", keyToId.get(u.key) ?? null, keyToId.get(u.key) ?? null, `${u.name}: ${u.changes.join(", ")}`);
  tick();

  // 4. runtime agents for new hires.
  for (const c of created) {
    say(`Creating runtime agent for ${c.spec.name}`);
    await ensureRuntimeAgent(c.id);
    tick();
  }

  // 5. one delegation-policy reconcile for the whole org, then instructions for everyone.
  say("Applying collaboration policy");
  await reconcileDelegationPolicy();
  say("Writing instructions");
  for (const c of created) await provision(c.id, { policy: false, instructions: false }); // session + permission check
  await rewriteAllInstructions();
  tick();

  // 6. recurring jobs for new hires (as designed in the org chart).
  const tz = doc.company.timezone || "UTC";
  for (const c of created) {
    const r = getEmployeeRow(c.id);
    if (r.status !== "ready") { say(`${c.spec.name} is not ready: ${r.statusDetail ?? "degraded"}`); tick(); continue; }
    for (const j of c.spec.jobs) {
      say(`Scheduling "${j.name}" for ${c.spec.name}`);
      await createJob({ employeeId: c.id, name: j.name, instructions: j.instructions, schedule: presetToSchedule(jobPreset(j, tz)), enabled: true });
    }
    recordEvent("employee.hired", "employee", c.id, c.id, `${c.spec.name} hired as ${c.spec.title}`);
    tick();
  }
  discardDraft();
}

function jobPreset(j: JobTemplate, timezone: string) {
  if (j.schedule.preset === "weekly") return { preset: "weekly" as const, day: j.schedule.day, time: j.schedule.time, timezone };
  return { preset: j.schedule.preset, time: j.schedule.time, timezone };
}

/** Make a draft from the live org, if none exists, so the builder always has something to edit. */
export function draftOrLive(): { doc: CompanyDoc; isDraft: boolean } {
  const d = getDraft();
  return d ? { doc: d, isDraft: true } : { doc: liveDoc(), isDraft: false };
}

export const employeeCount = () => listEmployees().length;
export { slugKey };
