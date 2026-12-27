import { eq } from "drizzle-orm";
import { db, schema } from "../db";
import { runtime } from "../runtime/openclaw-adapter";
import { serverConfig } from "../config";
import { errors } from "../../domain/errors";
import type { Job, JobInput, Run, Schedule } from "../../domain/types";
import { mapJob, mapRun, agentFromSessionKey, toRuntimeSchedule, type RawCronJob, type RawCronRun } from "../runtime/normalize";
import { getEmployeeRow, employeeByAgentId } from "./employees";
import { cronMinIntervalMs } from "../../domain/schedule-policy";
import { findReceipt, logOperation, saveReceipt } from "./operations";

const now = () => new Date().toISOString();

export function assertSchedulePolicy(s: Schedule) {
  const { minJobIntervalMs } = serverConfig().limits;
  if (s.kind === "every" && s.intervalMs < minJobIntervalMs) throw errors.policy(`Jobs cannot run more often than every ${minJobIntervalMs / 60000} minutes`);
  if (s.kind === "cron") {
    const iv = cronMinIntervalMs(s.expression);
    if (iv !== null && iv < minJobIntervalMs) throw errors.policy(`Jobs cannot run more often than every ${minJobIntervalMs / 60000} minutes`);
  }
  if (s.kind === "at" && new Date(s.at).getTime() < Date.now() - 60_000) throw errors.validation("One-time jobs must be scheduled in the future");
}

async function rawJobs(): Promise<RawCronJob[]> {
  const res = await runtime().call<{ jobs?: RawCronJob[] }>("cron.list", { includeDisabled: true });
  return res.jobs ?? [];
}

export async function listJobs(employeeId?: string): Promise<Job[]> {
  const links = new Map(db().select().from(schema.jobLinks).all().map((l) => [l.runtimeJobId, l]));
  const jobs = (await rawJobs())
    .map((j) => {
      const link = links.get(j.id);
      const emp = link ? undefined : j.agentId ? employeeByAgentId(j.agentId) : undefined;
      return mapJob(j, link ?? (emp ? { employeeId: emp.id, origin: "unknown" as const } : undefined));
    })
    .filter((j): j is Job => Boolean(j));
  return employeeId ? jobs.filter((j) => j.employeeId === employeeId) : jobs;
}

export async function getJob(jobId: string): Promise<Job> {
  const j = (await listJobs()).find((x) => x.id === jobId);
  if (!j) throw errors.notFound("Job");
  return j;
}

export async function createJob(input: JobInput): Promise<Job> {
  const emp = getEmployeeRow(input.employeeId);
  if (emp.status !== "ready") throw errors.conflict("Employee is not ready; finish setup before scheduling work");
  assertSchedulePolicy(input.schedule);
  const active = (await rawJobs()).filter((j) => j.enabled).length;
  if (input.enabled && active >= serverConfig().limits.maxActiveJobs) throw errors.policy(`Limit of ${serverConfig().limits.maxActiveJobs} active jobs reached`);
  const params = {
    name: input.name,
    agentId: emp.runtimeAgentId,
    enabled: input.enabled,
    schedule: toRuntimeSchedule(input.schedule),
    sessionTarget: "isolated",
    wakeMode: "now",
    payload: { kind: "agentTurn", message: input.instructions },
    // T0: no external delivery. Results stay in run history (no sends, no publications).
    delivery: { mode: "none" },
  };
  const created = await runtime().call<RawCronJob & { job?: RawCronJob }>("cron.add", params);
  const job = (created.job ?? created) as RawCronJob;
  if (!job?.id) throw errors.runtimeOffline("Scheduler did not return a job id");
  db().insert(schema.jobLinks).values({
    runtimeJobId: job.id, employeeId: emp.id, origin: "operator",
    timezone: input.schedule.kind === "manual" || input.schedule.kind === "every" ? null : input.schedule.timezone, createdAt: now(),
  }).onConflictDoNothing().run();
  logOperation("job.create", job.id, "succeeded");
  return getJob(job.id);
}

export async function updateJob(jobId: string, patch: { name?: string; instructions?: string; schedule?: Schedule; enabled?: boolean }): Promise<Job> {
  await getJob(jobId);
  if (patch.schedule) assertSchedulePolicy(patch.schedule);
  const p: Record<string, unknown> = {};
  if (patch.name !== undefined) p.name = patch.name;
  if (patch.enabled !== undefined) p.enabled = patch.enabled;
  if (patch.schedule) p.schedule = toRuntimeSchedule(patch.schedule);
  if (patch.instructions !== undefined) p.payload = { kind: "agentTurn", message: patch.instructions };
  await runtime().call("cron.update", { id: jobId, patch: p });
  if (patch.schedule && patch.schedule.kind !== "every" && patch.schedule.kind !== "manual") {
    db().update(schema.jobLinks).set({ timezone: patch.schedule.timezone }).where(eq(schema.jobLinks.runtimeJobId, jobId)).run();
  }
  logOperation(patch.enabled === false ? "job.pause" : patch.enabled === true ? "job.resume" : "job.update", jobId, "succeeded");
  return getJob(jobId);
}

export async function deleteJob(jobId: string) {
  await getJob(jobId);
  await runtime().call("cron.remove", { id: jobId });
  db().delete(schema.jobLinks).where(eq(schema.jobLinks.runtimeJobId, jobId)).run();
  logOperation("job.delete", jobId, "succeeded");
}

/** Run now. Enqueue is not completion: the caller polls run history for the terminal state. */
export async function runJobNow(jobId: string, requestId: string): Promise<{ runId: string; replayed: boolean }> {
  const prior = findReceipt(requestId);
  if (prior?.runtimeRunId) return { runId: prior.runtimeRunId, replayed: true };
  const job = await getJob(jobId);
  if (job.employeeId) {
    const emp = getEmployeeRow(job.employeeId);
    if (emp.status === "archived") throw errors.conflict("Employee is archived");
  }
  const res = await runtime().call<{ ok?: boolean; enqueued?: boolean; runId?: string; reason?: string }>("cron.run", { id: jobId, mode: "force" });
  if (!res.runId) throw errors.conflict(`Job was not started${res.reason ? `: ${res.reason}` : ""}`);
  saveReceipt(requestId, "cron.run", job.employeeId ?? null, res.runId);
  logOperation("job.run", jobId, "succeeded");
  return { runId: res.runId, replayed: false };
}

export async function listRuns(opts: { jobId?: string; limit?: number } = {}): Promise<Run[]> {
  const params: Record<string, unknown> = opts.jobId ? { id: opts.jobId, scope: "job", limit: opts.limit ?? 50 } : { scope: "all", limit: opts.limit ?? 100 };
  const res = await runtime().call<{ entries?: RawCronRun[] }>("cron.runs", params);
  const links = new Map(db().select().from(schema.jobLinks).all().map((l) => [l.runtimeJobId, l]));
  return (res.entries ?? []).map((e) => {
    const agentId = agentFromSessionKey(e.sessionKey);
    const run = mapRun(e, agentId);
    const emp = links.get(e.jobId)?.employeeId ?? (agentId ? employeeByAgentId(agentId)?.id : undefined);
    return { ...run, employeeId: emp };
  });
}

/** Pause every enabled job of an agent (used on archive). */
export async function pauseJobsForAgent(agentId: string): Promise<number> {
  const jobs = (await rawJobs()).filter((j) => j.agentId === agentId && j.enabled);
  for (const j of jobs) await runtime().call("cron.update", { id: j.id, patch: { enabled: false } });
  return jobs.length;
}
