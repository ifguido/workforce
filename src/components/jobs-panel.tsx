"use client";
import { useState } from "react";
import { apiFetch, ApiError, usePoll, uuid } from "./client-api";
import { Badge, Button, Empty, ErrorNote, Field, Input, Mono, Select, Textarea, fmtTime, statusTone } from "./ui";
import { Markdown } from "./markdown";
import { describeSchedule, presetToSchedule, scheduleToPreset, WEEKDAYS, type Preset } from "@/domain/presets";
import type { Employee, Job, Run } from "@/domain/types";

const browserTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

function ScheduleEditor({ value, onChange }: { value: Preset; onChange: (p: Preset) => void }) {
  const tz = "timezone" in value ? value.timezone : browserTz();
  const time = "time" in value ? value.time : "09:00";
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr]">
      <Field label="Repeat">
        <Select value={value.preset} onChange={(e) => {
          const p = e.target.value as Preset["preset"];
          if (p === "hourly") onChange({ preset: "hourly", everyHours: 4 });
          else if (p === "once") onChange({ preset: "once", at: new Date(Date.now() + 3600_000).toISOString(), timezone: tz });
          else if (p === "weekly") onChange({ preset: "weekly", day: "mon", time, timezone: tz });
          else onChange({ preset: p, time, timezone: tz });
        }}>
          <option value="daily">Every day</option>
          <option value="weekdays">Weekdays (Mon–Fri)</option>
          <option value="weekly">Every week</option>
          <option value="hourly">Every few hours</option>
          <option value="once">Once</option>
        </Select>
      </Field>
      {value.preset === "weekly" && (
        <Field label="Day">
          <Select value={value.day} onChange={(e) => onChange({ ...value, day: e.target.value as (typeof WEEKDAYS)[number] })}>
            {WEEKDAYS.map((d) => <option key={d} value={d}>{d[0].toUpperCase() + d.slice(1)}</option>)}
          </Select>
        </Field>
      )}
      {(value.preset === "daily" || value.preset === "weekdays" || value.preset === "weekly") && (
        <Field label="Time"><Input type="time" value={value.time} onChange={(e) => onChange({ ...value, time: e.target.value })} required /></Field>
      )}
      {value.preset === "hourly" && (
        <Field label="Every (hours)"><Input type="number" min={1} max={24} value={value.everyHours} onChange={(e) => onChange({ ...value, everyHours: Number(e.target.value) })} /></Field>
      )}
      {value.preset === "once" && (
        <Field label="When (your local time)">
          <Input type="datetime-local" value={new Date(Date.parse(value.at) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)}
            onChange={(e) => onChange({ ...value, at: new Date(e.target.value).toISOString() })} />
        </Field>
      )}
      {value.preset !== "hourly" && (
        <Field label="Timezone"><Input value={tz} onChange={(e) => onChange({ ...value, timezone: e.target.value } as Preset)} /></Field>
      )}
    </div>
  );
}

function JobForm({ employees, initial, fixedEmployeeId, onDone }: { employees: Employee[]; initial?: Job; fixedEmployeeId?: string; onDone: () => void }) {
  const [employeeId, setEmployeeId] = useState(initial?.employeeId ?? fixedEmployeeId ?? employees[0]?.id ?? "");
  const [name, setName] = useState(initial?.name ?? "");
  const [instructions, setInstructions] = useState(initial?.instructions ?? "");
  const [preset, setPreset] = useState<Preset>((initial && scheduleToPreset(initial.schedule)) || { preset: "weekdays", time: "09:00", timezone: browserTz() });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  return (
    <form className="grid gap-4 border border-line bg-bg p-4" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      setError(null);
      try {
        const schedule = presetToSchedule(preset);
        if (initial) await apiFetch(`/api/jobs/${initial.id}`, { method: "PATCH", body: { name, instructions, schedule } });
        else await apiFetch("/api/jobs", { method: "POST", body: { employeeId, name, instructions, schedule, enabled: true } });
        onDone();
      } catch (err) {
        setError(err as ApiError);
      } finally {
        setBusy(false);
      }
    }}>
      {!fixedEmployeeId && !initial && (
        <Field label="Employee">
          <Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
            {employees.filter((x) => x.status === "ready").map((x) => <option key={x.id} value={x.id}>{x.name} · {x.title}</option>)}
          </Select>
        </Field>
      )}
      <Field label="Job name"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required placeholder="Morning pipeline review" /></Field>
      <Field label="What should they do each time?"><Textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={3} maxLength={8000} required /></Field>
      <ScheduleEditor value={preset} onChange={setPreset} />
      <p className="text-xs text-muted">Preview: {describeSchedule(presetToSchedule(preset))}. Jobs run on the Gateway even when this page is closed, as long as the Gateway is running. Results stay in Workforce; nothing is sent externally.</p>
      <ErrorNote error={error} />
      <div className="flex gap-2">
        <Button variant="primary" type="submit" disabled={busy}>{initial ? "Save job" : "Create job"}</Button>
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}

function RunList({ jobId, highlight }: { jobId: string; highlight?: string }) {
  const { data, error } = usePoll<{ runs: Run[] }>(`/api/runs?jobId=${encodeURIComponent(jobId)}`, highlight ? 2000 : 15000);
  if (error) return <ErrorNote error={error} />;
  const runs = data?.runs ?? [];
  const waiting = highlight && !runs.some((r) => r.runtimeRunId === highlight);
  return (
    <div className="grid gap-2">
      {waiting && <div className="text-sm"><Badge tone="warn">queued</Badge> <Mono>{highlight}</Mono> <span className="text-muted">— enqueued, waiting for a terminal entry in run history</span></div>}
      {runs.length === 0 && !waiting && <p className="text-sm text-muted">No runs yet.</p>}
      {runs.map((r) => (
        <details key={r.id} className="border border-line bg-surface p-2 text-sm" open={r.runtimeRunId === highlight}>
          <summary className="flex cursor-pointer flex-wrap items-center gap-2">
            <Badge tone={statusTone(r.status)}>runtime: {r.status}</Badge>
            <Badge tone={r.outcome === "delivered" ? "ok" : r.outcome === "blocked" ? "err" : "muted"}>outcome: {r.outcome === "unknown" ? "not reported" : r.outcome}</Badge>
            <span>{fmtTime(r.finishedAt ?? r.startedAt)}</span>
            {r.durationMs !== undefined && <Mono>{(r.durationMs / 1000).toFixed(1)}s</Mono>}
            {r.model && <Mono>{r.model}</Mono>}
            <Mono title="runtime run id">{r.runtimeRunId}</Mono>
          </summary>
          <div className="mt-2 grid gap-2">
            {r.summary && <Markdown text={r.summary} />}
            {r.error && <ErrorNote error={{ code: r.error.code, message: r.error.message }} />}
            {r.sessionKey && <Mono>session {r.sessionKey}</Mono>}
          </div>
        </details>
      ))}
    </div>
  );
}

function JobRow({ job, employee, onChanged, employees }: { job: Job; employee?: Employee; employees: Employee[]; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [lastRunId, setLastRunId] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showRuns, setShowRuns] = useState(false);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try { await fn(); onChanged(); } catch (e) { setError(e as ApiError); } finally { setBusy(false); }
  };
  return (
    <li className="grid gap-3 border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{job.name}</span>
            <Badge tone={job.enabled ? "ok" : "muted"}>{job.enabled ? "enabled" : "paused"}</Badge>
            {!job.managed && <Badge tone="muted">not created by Workforce</Badge>}
          </div>
          <div className="mt-1 text-sm text-muted">{employee ? `${employee.name} · ` : job.runtimeAgentId ? `${job.runtimeAgentId} · ` : ""}{describeSchedule(job.schedule)}</div>
          <div className="mt-1 text-xs text-muted">
            Next run: <span className="font-mono">{job.enabled ? fmtTime(job.nextRunAt) : "—"}</span> · Last: <span className="font-mono">{fmtTime(job.lastRunAt)}</span>{job.lastRunStatus && <> · <Badge tone={statusTone(job.lastRunStatus)}>{job.lastRunStatus}</Badge></>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => act(async () => {
            const r = await apiFetch<{ runId: string }>(`/api/jobs/${job.id}/run`, { method: "POST", body: { requestId: uuid() } });
            setLastRunId(r.runId);
            setShowRuns(true);
          })}>Run now</Button>
          <Button disabled={busy} onClick={() => act(() => apiFetch(`/api/jobs/${job.id}`, { method: "PATCH", body: { enabled: !job.enabled } }))}>{job.enabled ? "Pause" : "Resume"}</Button>
          <Button disabled={busy} onClick={() => setEditing((v) => !v)}>Edit</Button>
          {confirmDelete
            ? <Button variant="danger" disabled={busy} onClick={() => act(() => apiFetch(`/api/jobs/${job.id}`, { method: "DELETE" }))}>Confirm delete</Button>
            : <Button variant="ghost" onClick={() => setConfirmDelete(true)}>Delete</Button>}
        </div>
      </div>
      {job.instructions && <p className="whitespace-pre-wrap text-sm">{job.instructions}</p>}
      <ErrorNote error={error} />
      {editing && <JobForm employees={employees} initial={job} onDone={() => { setEditing(false); onChanged(); }} />}
      <div>
        <button className="text-sm underline" onClick={() => setShowRuns((v) => !v)}>{showRuns ? "Hide run history" : "Show run history"}</button>
        {showRuns && <div className="mt-2"><RunList jobId={job.id} highlight={lastRunId} /></div>}
      </div>
    </li>
  );
}

export function JobsPanel({ employeeId }: { employeeId?: string }) {
  const q = employeeId ? `?employeeId=${employeeId}` : "";
  const jobs = usePoll<{ jobs: Job[] }>(`/api/jobs${q}`, 15000);
  const emps = usePoll<{ employees: Employee[] }>("/api/employees", 30000);
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState<"all" | "enabled" | "paused">("all");
  const [who, setWho] = useState<string>("all");
  const employees = emps.data?.employees ?? [];
  const list = (jobs.data?.jobs ?? [])
    .filter((j) => filter === "all" || (filter === "enabled" ? j.enabled : !j.enabled))
    .filter((j) => who === "all" || j.employeeId === who);
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => setCreating(true)} disabled={creating || employees.every((e) => e.status !== "ready")}>New job</Button>
        <Select aria-label="Status filter" className="w-36" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="all">All</option><option value="enabled">Enabled</option><option value="paused">Paused</option>
        </Select>
        {!employeeId && (
          <Select aria-label="Employee filter" className="w-48" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="all">All employees</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </Select>
        )}
      </div>
      {creating && <JobForm employees={employees} fixedEmployeeId={employeeId} onDone={() => { setCreating(false); void jobs.refresh(); }} />}
      <ErrorNote error={jobs.error} />
      {jobs.loading && !jobs.data && <p className="text-sm text-muted">Loading jobs from the scheduler…</p>}
      {jobs.data && list.length === 0 && <Empty>No jobs. Give an employee recurring work with “New job”.</Empty>}
      <ul className="grid gap-3">
        {list.map((j) => <JobRow key={j.id} job={j} employee={employees.find((e) => e.id === j.employeeId)} employees={employees} onChanged={() => void jobs.refresh()} />)}
      </ul>
    </div>
  );
}
