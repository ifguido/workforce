import crypto from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { db, schema } from "../db";
import { runtime } from "../runtime/openclaw-adapter";
import { serverConfig } from "../config";
import { AppError, errors } from "../../domain/errors";
import type { Employee, EmployeeInput } from "../../domain/types";
import { mergeManagedBlock, renderManagedBlock, slugAgentId, type Colleague } from "./instructions";
import { roleByKey, type Kpi } from "@workforce/company";
import { getCompany, departmentName } from "./company";
import { companyKnowledge } from "./knowledge";
import { computerAccess } from "./computer";
import { CAPS } from "./caps";
import type { BlockedTask } from "./instructions";
import { logOperation, finishOperation } from "./operations";
import { redact } from "../security/redact";

type Row = typeof schema.employees.$inferSelect;
const now = () => new Date().toISOString();

// Tools that must never appear in an employee's effective tool set in T0.
const DANGEROUS = /^(exec|bash|process|read|write|edit|apply_patch|browser|web_fetch|web_search|gateway|cron|message|nodes|sessions_spawn|subagents|canvas|code_execution|automations)$/;

function collaboratorsOf(employeeId: string): string[] {
  return db().select().from(schema.collaborations).where(eq(schema.collaborations.fromEmployeeId, employeeId)).all().map((r) => r.toEmployeeId);
}

export function profileOf(r: Row): { responsibilities: string[]; kpis: Kpi[]; dailyTokenBudget: number | null } {
  try {
    const p = r.profileJson ? JSON.parse(r.profileJson) : {};
    return { responsibilities: Array.isArray(p.responsibilities) ? p.responsibilities : [], kpis: Array.isArray(p.kpis) ? p.kpis : [], dailyTokenBudget: typeof p.dailyTokenBudget === "number" ? p.dailyTokenBudget : null };
  } catch {
    return { responsibilities: [], kpis: [], dailyTokenBudget: null };
  }
}

function toEmployee(r: Row): Employee {
  const p = profileOf(r);
  return {
    id: r.id,
    runtimeAgentId: r.runtimeAgentId,
    name: r.name,
    title: r.title,
    mission: r.mission,
    managerId: r.managerId ?? undefined,
    collaboratorIds: collaboratorsOf(r.id),
    toolGrantIds: ["colleagues"],
    status: r.status,
    statusDetail: r.statusDetail ?? undefined,
    createdAt: r.createdAt,
    orgKey: r.orgKey ?? undefined,
    roleKey: r.roleKey ?? undefined,
    department: r.department ?? undefined,
    responsibilities: p.responsibilities,
    kpis: p.kpis,
    dailyTokenBudget: p.dailyTokenBudget ?? undefined,
  };
}

export function listEmployees(includeArchived = false): Employee[] {
  const rows = includeArchived
    ? db().select().from(schema.employees).all()
    : db().select().from(schema.employees).where(ne(schema.employees.status, "archived")).all();
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(toEmployee);
}

export function getEmployeeRow(id: string): Row {
  const r = db().select().from(schema.employees).where(eq(schema.employees.id, id)).get();
  if (!r) throw errors.notFound("Employee");
  return r;
}
export const getEmployee = (id: string) => toEmployee(getEmployeeRow(id));

export function employeeByAgentId(agentId: string): Row | undefined {
  return db().select().from(schema.employees).where(eq(schema.employees.runtimeAgentId, agentId)).get();
}

function assertActive(ids: string[], selfId?: string) {
  for (const id of ids) {
    if (id === selfId) throw errors.validation("An employee cannot be their own collaborator or manager");
    const r = db().select().from(schema.employees).where(eq(schema.employees.id, id)).get();
    if (!r || r.status === "archived") throw errors.validation("Unknown or archived colleague", { id });
  }
}

function assertUniqueName(name: string, selfId?: string) {
  const clash = listEmployees().find((e) => e.name.trim().toLowerCase() === name.trim().toLowerCase() && e.id !== selfId);
  if (clash) throw errors.conflict(`An employee named ${clash.name} already exists`, { id: clash.id });
}

async function uniqueAgentId(name: string): Promise<string> {
  const listed = await runtime().call<{ agents: Array<{ id: string }> }>("agents.list", {});
  const taken = new Set([...listed.agents.map((a) => a.id), ...db().select().from(schema.employees).all().map((e) => e.runtimeAgentId)]);
  const base = slugAgentId(name);
  if (!taken.has(base) && base !== "main") return base;
  for (let i = 2; i < 100; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
  return `${base}-${crypto.randomBytes(3).toString("hex")}`;
}

// ---------- runtime reconciliation ----------

const asColleague = (c: Row): Colleague => ({ runtimeAgentId: c.runtimeAgentId, name: c.name, title: c.title, department: departmentName(c.department) });

/** True for the employee who plans goals and triages proposals. */
export function coordinatorRow(): Row | undefined {
  const active = db().select().from(schema.employees).where(ne(schema.employees.status, "archived")).all().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return active.find((e) => e.roleKey === "chief-of-staff") ?? active.find((e) => e.roleKey === "ceo") ?? active.find((e) => /chief of staff/i.test(e.title)) ?? active.find((e) => !e.managerId);
}

/** Tasks that stopped (blocked or failed) and are not cancelled, newest first, for the coordinator. */
export function blockedWork(limit = 15): BlockedTask[] {
  const tasks = db().select().from(schema.tasks).all().filter((t) => t.status === "blocked" || t.status === "failed");
  const people = new Map(db().select().from(schema.employees).all().map((e) => [e.id, e]));
  const goals = new Map(db().select().from(schema.goals).all().map((g) => [g.id, g]));
  return tasks
    .filter((t) => !t.goalId || !["cancelled", "done"].includes(goals.get(t.goalId)?.status ?? ""))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, limit)
    .map((t) => ({
      id: t.id, title: t.title, assignee: people.get(t.assigneeId)?.name ?? "unknown", goal: t.goalId ? goals.get(t.goalId)?.title : undefined,
      reason: (t.blockedReason ?? "").replace(/\s+/g, " ").trim().slice(0, 280) || undefined, status: t.status, attempts: t.attempts, maxAttempts: CAPS.attempts,
    }));
}

/** Changes whenever the coordinator's blocked-work list would render differently. */
export function blockedWorkDigest(): string {
  return blockedWork().map((b) => `${b.id}:${b.status}:${b.attempts}:${b.reason ?? ""}`).join("|");
}

/** Write the managed AGENTS.md block with an optimistic precondition (expectedHash/expectedMissing). */
export async function writeInstructions(r: Row, opts: { opsSnapshot?: string } = {}): Promise<string> {
  const rt = runtime();
  const wantsSnapshot = Boolean(r.roleKey && roleByKey(r.roleKey)?.receivesOpsSnapshot);
  if (opts.opsSnapshot && wantsSnapshot) {
    const valueJson = JSON.stringify(opts.opsSnapshot);
    db().insert(schema.settings).values({ key: "ops.snapshot", valueJson }).onConflictDoUpdate({ target: schema.settings.key, set: { valueJson } }).run();
  }
  const snapRow = wantsSnapshot ? db().select().from(schema.settings).where(eq(schema.settings.key, "ops.snapshot")).get() : undefined;
  const opsSnapshot = wantsSnapshot ? opts.opsSnapshot ?? (snapRow ? (JSON.parse(snapRow.valueJson) as string) : undefined) : undefined;
  const active = db().select().from(schema.employees).where(ne(schema.employees.status, "archived")).all();
  const byId = new Map(active.map((e) => [e.id, e]));
  const colleagues = collaboratorsOf(r.id).map((id) => byId.get(id)).filter((c): c is Row => Boolean(c)).map(asColleague);
  const mgrRow = r.managerId ? byId.get(r.managerId) : undefined;
  const reports = active.filter((e) => e.managerId === r.id).map(asColleague);
  const role = r.roleKey ? roleByKey(r.roleKey) : undefined;
  const profile = profileOf(r);
  const company = getCompany();
  const isCoordinator = coordinatorRow()?.id === r.id;
  const block = renderManagedBlock({
    name: r.name, title: r.title, mission: r.mission, department: departmentName(r.department),
    company: company.exists ? company.profile : null,
    manager: mgrRow ? asColleague(mgrRow) : undefined, reports, colleagues,
    responsibilities: profile.responsibilities, playbook: role?.playbook ?? [], kpis: profile.kpis,
    coordinator: isCoordinator,
    roster: isCoordinator ? active.filter((e) => e.id !== r.id).map(asColleague) : undefined,
    blocked: isCoordinator ? blockedWork() : undefined,
    opsSnapshot,
    computer: await computerAccess().then((c) => (c.enabled ? { nodeName: c.nodeName ?? "the founder's computer", platform: c.platform } : undefined)).catch(() => undefined),
    knowledge: companyKnowledge(),
  });

  const current = await rt.call<{ file?: { missing?: boolean; content?: string; hash?: string } }>("agents.files.get", { agentId: r.runtimeAgentId, name: "AGENTS.md" });
  const f = current.file ?? {};
  const content = mergeManagedBlock(f.missing ? null : f.content ?? null, block);
  if (!f.missing && f.content === content) return f.hash ?? "";
  const pre = f.missing || !f.hash ? { expectedMissing: true } : { expectedHash: f.hash };
  const set = await rt.call<{ file?: { hash?: string } }>("agents.files.set", { agentId: r.runtimeAgentId, name: "AGENTS.md", content, ...pre });
  const hash = set.file?.hash ?? null;
  db().update(schema.employees).set({ instructionsHash: hash, updatedAt: now() }).where(eq(schema.employees.id, r.id)).run();
  return hash ?? "";
}

const BOOTSTRAP_DONE = "# BOOTSTRAP.md\n\nSetup is complete. Your name, role and instructions are managed by Workforce in AGENTS.md and IDENTITY.md. Do not run a first-run ritual and do not ask what to call you.\n";

/**
 * Replace OpenClaw's first-run templates (BOOTSTRAP.md birth sequence, empty IDENTITY.md, empty
 * USER.md) with the employee's real identity. Only files still matching the stock templates are
 * touched, each with an expectedHash precondition; anything edited by a person is left alone.
 */
export async function seedIdentity(r: Row): Promise<void> {
  const rt = runtime();
  const company = getCompany();
  const co = company.exists && company.profile.name ? company.profile.name : "the company";
  const files: Array<{ name: string; isTemplate: (c: string) => boolean; content: string }> = [
    { name: "BOOTSTRAP.md", isTemplate: (c) => c.startsWith("# BOOTSTRAP.md - Birth Sequence"), content: BOOTSTRAP_DONE },
    { name: "IDENTITY.md", isTemplate: (c) => /^# IDENTITY\.md - Who Am I\?/.test(c) && /- \*\*Name:\*\*\s*\n/.test(c), content: `# IDENTITY.md - Who Am I?\n\n- **Name:** ${r.name}\n- **Role:** ${r.title} at ${co}\n- **Vibe:** professional, concise, evidence-first\n` },
    { name: "USER.md", isTemplate: (c) => c.startsWith("# USER.md - User Model") && !/^(Always|Never|Prefer)/m.test(c), content: `# USER.md - User Model\n\n## Directives\nAlways treat the user as the founder and CEO of ${co}; they make final decisions.\nAlways be concise and state what is unknown.\nNever claim an external action (email, post, payment) was done; draft it for approval.\n` },
  ];
  for (const f of files) {
    const cur = await rt.call<{ file?: { missing?: boolean; content?: string; hash?: string } }>("agents.files.get", { agentId: r.runtimeAgentId, name: f.name });
    const file = cur.file ?? {};
    if (file.missing || !file.hash || !f.isTemplate(file.content ?? "")) continue;
    await rt.call("agents.files.set", { agentId: r.runtimeAgentId, name: f.name, content: f.content, expectedHash: file.hash });
  }
}

/** Rewrite every active employee's instructions (company profile, roster or reporting changed). */
export async function rewriteAllInstructions(opts: { identity?: boolean } = {}): Promise<void> {
  for (const r of db().select().from(schema.employees).where(eq(schema.employees.status, "ready")).all()) {
    await writeInstructions(r);
    if (opts.identity) await seedIdentity(r);
  }
}

/**
 * Directed, send-only delegation, applied with config.patch + baseHash precondition.
 * Per-employee send lists are rebuilt from Workforce's collaborations. The global allow list is
 * merged: entries this install does not manage (other Workforce installs, operator agents) are
 * kept; this install's archived employees are removed. It is never empty (empty means ALL).
 */
export async function reconcileDelegationPolicy(): Promise<void> {
  const rt = runtime();
  const active = db().select().from(schema.employees).where(ne(schema.employees.status, "archived")).all();
  const archived = db().select().from(schema.employees).where(eq(schema.employees.status, "archived")).all();
  const idToAgent = new Map(active.map((e) => [e.id, e.runtimeAgentId]));
  const entries: Record<string, { tools: { agentToAgent: { send: string[] } } }> = {
    main: { tools: { agentToAgent: { send: [] } } },
  };
  for (const e of active) {
    const send = collaboratorsOf(e.id).map((id) => idToAgent.get(id)).filter((x): x is string => Boolean(x));
    entries[e.runtimeAgentId] = { tools: { agentToAgent: { send } } };
  }
  // Archived employees keep an explicit deny so a lingering runtime agent cannot send.
  for (const e of archived) entries[e.runtimeAgentId] = { tools: { agentToAgent: { send: [] } } };
  const patch = {
    tools: { agentToAgent: { enabled: true, allow: ["main", ...active.map((e) => e.runtimeAgentId)] } },
    agents: { entries },
  };
  const replacePaths = ["tools.agentToAgent.allow", ...Object.keys(entries).map((id) => `agents.entries.${id}.tools.agentToAgent.send`)];
  for (let attempt = 0; attempt < 3; attempt++) {
    const cfg = await rt.call<{ hash?: string; config?: { tools?: { agentToAgent?: { allow?: unknown } } } }>("config.get", {});
    const current = Array.isArray(cfg.config?.tools?.agentToAgent?.allow) ? (cfg.config!.tools!.agentToAgent!.allow as unknown[]).filter((x): x is string => typeof x === "string") : [];
    const mine = new Set([...active, ...archived].map((e) => e.runtimeAgentId));
    patch.tools.agentToAgent.allow = [...new Set(["main", ...current.filter((id) => !mine.has(id) && id !== "*"), ...active.map((e) => e.runtimeAgentId)])];
    try {
      await rt.call("config.patch", { raw: JSON.stringify(patch), baseHash: cfg.hash, replacePaths, note: "workforce: delegation policy", response: "summary" });
      return;
    } catch (e) {
      // Retry only on a base-hash race; anything else is surfaced.
      if (e instanceof AppError && /hash|changed|stale|conflict/i.test(e.message) && attempt < 2) continue;
      throw e;
    }
  }
}

async function verifyTools(r: Row): Promise<string[]> {
  const rt = runtime();
  const key = r.mainSessionKey ?? `agent:${r.runtimeAgentId}:main`;
  const res = await rt.call<Record<string, unknown>>("tools.effective", { agentId: r.runtimeAgentId, sessionKey: key });
  const ids: string[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (typeof o.id === "string" && ("label" in o || "source" in o || "description" in o)) ids.push(o.id);
      Object.values(o).forEach(walk);
    }
  };
  walk(res);
  return ids;
}

export async function effectiveTools(id: string) {
  const r = getEmployeeRow(id);
  const ids = await verifyTools(r);
  const tools = [...new Set(ids)].filter((t) => !["core", "presence"].includes(t));
  // `exec` is expected only when computer access pins it to the paired node host
  // (never the Gateway); anything else on the list is still a hard failure.
  const access = tools.includes("exec") ? await computerAccess({ fresh: true }).catch(() => undefined) : undefined;
  const ok = (t: string) => t === "exec" && Boolean(access?.enabled);
  return { tools, dangerous: tools.filter((t) => DANGEROUS.test(t) && !ok(t)) };
}

async function ensureMainSession(r: Row): Promise<string> {
  const key = `agent:${r.runtimeAgentId}:main`;
  const res = await runtime().call<{ key?: string; sessionKey?: string }>("sessions.create", { key, agentId: r.runtimeAgentId });
  const stored = String(res.key ?? res.sessionKey ?? key);
  db().update(schema.employees).set({ mainSessionKey: stored, updatedAt: now() }).where(eq(schema.employees.id, r.id)).run();
  return stored;
}

/** Bring one employee to "ready", or mark it degraded with a safe reason. Idempotent. */
export async function provision(id: string, opts: { policy?: boolean; instructions?: boolean } = {}): Promise<Employee> {
  let r = getEmployeeRow(id);
  const op = logOperation("employee.provision", id);
  const step = (s: string) => db().update(schema.employees).set({ statusDetail: s, updatedAt: now() }).where(eq(schema.employees.id, id)).run();
  try {
    step("creating runtime agent");
    const listed = await runtime().call<{ agents: Array<{ id: string }> }>("agents.list", {});
    if (!listed.agents.some((a) => a.id === r.runtimeAgentId)) {
      const created = await runtime().call<{ agentId: string; workspace?: string }>("agents.create", { name: r.name, agentId: r.runtimeAgentId });
      // Persist the ID the runtime returned, never an assumed slug.
      db().update(schema.employees).set({ runtimeAgentId: created.agentId, workspace: created.workspace ?? null, updatedAt: now() }).where(eq(schema.employees.id, id)).run();
      r = getEmployeeRow(id);
    }
    if (opts.instructions !== false) {
      step("writing instructions");
      await writeInstructions(r);
    }
    step("setting identity");
    await seedIdentity(r);
    if (opts.policy !== false) {
      step("applying collaboration policy");
      await reconcileDelegationPolicy();
    }
    step("opening main session");
    await ensureMainSession(r);
    r = getEmployeeRow(id);
    step("verifying permissions");
    const { dangerous } = await effectiveTools(id);
    if (dangerous.length) {
      db().update(schema.employees).set({ status: "degraded", statusDetail: `Unsafe tools exposed by runtime: ${dangerous.join(", ")}`, updatedAt: now() }).where(eq(schema.employees.id, id)).run();
      finishOperation(op, "failed", "unsafe effective tools");
      return getEmployee(id);
    }
    db().update(schema.employees).set({ status: "ready", statusDetail: null, updatedAt: now() }).where(eq(schema.employees.id, id)).run();
    finishOperation(op, "succeeded", null, r.runtimeAgentId);
  } catch (e) {
    const msg = e instanceof AppError ? `${e.code}: ${e.message}` : redact(String(e));
    db().update(schema.employees).set({ status: "degraded", statusDetail: msg.slice(0, 500), updatedAt: now() }).where(eq(schema.employees.id, id)).run();
    finishOperation(op, "failed", msg);
  }
  return getEmployee(id);
}

/** Create the runtime agent for a provisioning employee (batch phase 1). Idempotent. */
export async function ensureRuntimeAgent(id: string): Promise<Row> {
  const r = getEmployeeRow(id);
  const listed = await runtime().call<{ agents: Array<{ id: string }> }>("agents.list", {});
  if (listed.agents.some((a) => a.id === r.runtimeAgentId)) return r;
  const created = await runtime().call<{ agentId: string; workspace?: string }>("agents.create", { name: r.name, agentId: r.runtimeAgentId });
  db().update(schema.employees).set({ runtimeAgentId: created.agentId, workspace: created.workspace ?? null, statusDetail: "runtime agent created", updatedAt: now() }).where(eq(schema.employees.id, id)).run();
  return getEmployeeRow(id);
}

export interface CreateOptions { orgKey?: string; kpis?: Kpi[]; defer?: boolean }

export async function createEmployee(input: EmployeeInput, opts: CreateOptions = {}): Promise<Employee> {
  const cfg = serverConfig();
  if (listEmployees().length >= cfg.limits.maxEmployees) throw errors.policy(`Limit of ${cfg.limits.maxEmployees} employees reached`);
  assertActive(input.collaboratorIds);
  if (input.managerId) assertActive([input.managerId]);
  assertUniqueName(input.name);
  // Fail fast while offline: no local row, nothing half-created (A13).
  const agentId = await uniqueAgentId(input.name);
  const id = crypto.randomUUID();
  const t = now();
  db().transaction((tx) => {
    tx.insert(schema.employees).values({
      id, runtimeAgentId: agentId, name: input.name, title: input.title, mission: input.mission,
      managerId: input.managerId ?? null, status: "provisioning", statusDetail: "queued", createdAt: t, updatedAt: t,
      orgKey: opts.orgKey ?? null, roleKey: input.roleKey ?? null, department: input.department ?? roleByKey(input.roleKey ?? "")?.department ?? null,
      profileJson: JSON.stringify({
        responsibilities: input.responsibilities ?? roleByKey(input.roleKey ?? "")?.responsibilities ?? [],
        kpis: opts.kpis ?? roleByKey(input.roleKey ?? "")?.kpis ?? [],
        dailyTokenBudget: input.dailyTokenBudget ?? null,
      }),
    }).run();
    for (const to of new Set(input.collaboratorIds)) tx.insert(schema.collaborations).values({ fromEmployeeId: id, toEmployeeId: to }).run();
  });
  if (opts.defer) return getEmployee(id);
  return provision(id);
}

export async function updateEmployee(id: string, patch: Partial<EmployeeInput> & { kpis?: Kpi[]; orgKey?: string }, opts: { defer?: boolean } = {}): Promise<Employee> {
  const r = getEmployeeRow(id);
  if (r.status === "archived") throw errors.conflict("Archived employees cannot be edited");
  if (patch.collaboratorIds) assertActive(patch.collaboratorIds, id);
  if (patch.managerId) assertActive([patch.managerId], id);
  if (patch.name !== undefined) assertUniqueName(patch.name, id);
  db().transaction((tx) => {
    tx.update(schema.employees).set({
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.mission !== undefined ? { mission: patch.mission } : {}),
      ...(patch.managerId !== undefined ? { managerId: patch.managerId ?? null } : {}),
      ...(patch.roleKey !== undefined ? { roleKey: patch.roleKey } : {}),
      ...(patch.department !== undefined ? { department: patch.department } : {}),
      ...(patch.orgKey !== undefined ? { orgKey: patch.orgKey } : {}),
      ...(patch.responsibilities !== undefined || patch.kpis !== undefined || patch.dailyTokenBudget !== undefined
        ? { profileJson: JSON.stringify({ ...profileOf(r), ...(patch.responsibilities !== undefined ? { responsibilities: patch.responsibilities } : {}), ...(patch.kpis !== undefined ? { kpis: patch.kpis } : {}), ...(patch.dailyTokenBudget !== undefined ? { dailyTokenBudget: patch.dailyTokenBudget } : {}) }) }
        : {}),
      updatedAt: now(),
    }).where(eq(schema.employees.id, id)).run();
    if (patch.collaboratorIds) {
      tx.delete(schema.collaborations).where(eq(schema.collaborations.fromEmployeeId, id)).run();
      for (const to of new Set(patch.collaboratorIds)) tx.insert(schema.collaborations).values({ fromEmployeeId: id, toEmployeeId: to }).run();
    }
  });
  const fresh = getEmployeeRow(id);
  if (patch.name !== undefined && patch.name !== r.name) await runtime().call("agents.update", { agentId: fresh.runtimeAgentId, name: fresh.name });
  if (opts.defer) return getEmployee(id);
  await writeInstructions(fresh);
  // Colleagues who list this employee see the new name/title in their own instructions.
  if (patch.name !== undefined || patch.title !== undefined) {
    const referrers = db().select().from(schema.collaborations).where(eq(schema.collaborations.toEmployeeId, id)).all();
    for (const ref of referrers) {
      const rr = getEmployeeRow(ref.fromEmployeeId);
      if (rr.status !== "archived") await writeInstructions(rr);
    }
  }
  if (patch.collaboratorIds) await reconcileDelegationPolicy();
  return getEmployee(id);
}

/** Archive: pause the employee's jobs, revoke delegation both ways, keep runtime data. */
export async function archiveEmployee(id: string, pauseJobs: (agentId: string) => Promise<number>): Promise<Employee> {
  const r = getEmployeeRow(id);
  if (r.status === "archived") return toEmployee(r);
  const paused = await pauseJobs(r.runtimeAgentId);
  const referrers = db().select().from(schema.collaborations).where(eq(schema.collaborations.toEmployeeId, id)).all();
  db().transaction((tx) => {
    tx.delete(schema.collaborations).where(eq(schema.collaborations.toEmployeeId, id)).run();
    tx.delete(schema.collaborations).where(eq(schema.collaborations.fromEmployeeId, id)).run();
    tx.update(schema.employees).set({ status: "archived", statusDetail: `archived; ${paused} job(s) paused`, updatedAt: now() }).where(eq(schema.employees.id, id)).run();
    tx.update(schema.employees).set({ managerId: null }).where(and(eq(schema.employees.managerId, id), ne(schema.employees.id, id))).run();
  });
  await reconcileDelegationPolicy();
  for (const ref of referrers) {
    const rr = getEmployeeRow(ref.fromEmployeeId);
    if (rr.status !== "archived") await writeInstructions(rr);
  }
  logOperation("employee.archive", id, "succeeded");
  return getEmployee(id);
}
