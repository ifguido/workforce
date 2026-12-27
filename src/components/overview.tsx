"use client";
import Link from "next/link";
import { usePoll } from "./client-api";
import { Badge, Empty, ErrorNote, Mono, PageHeader, Section, fmtTime, statusTone } from "./ui";
import { describeSchedule } from "@/domain/presets";
import type { Employee, Job, Run, RuntimeHealth } from "@/domain/types";

export function Overview() {
  const h = usePoll<{ runtime: RuntimeHealth }>("/api/health", 10000);
  const emps = usePoll<{ employees: Employee[] }>("/api/employees", 15000);
  const jobs = usePoll<{ jobs: Job[] }>("/api/jobs", 20000);
  const runs = usePoll<{ runs: Run[] }>("/api/runs", 20000);
  const rt = h.data?.runtime;
  const upcoming = (jobs.data?.jobs ?? []).filter((j) => j.enabled && j.nextRunAt).sort((a, b) => a.nextRunAt!.localeCompare(b.nextRunAt!)).slice(0, 6);
  const name = (id?: string) => emps.data?.employees.find((e) => e.id === id)?.name ?? "—";
  return (
    <>
      <PageHeader title="Overview" actions={<Link href="/employees/new" className="inline-flex h-8 items-center rounded-[2px] border border-fg bg-fg px-3 text-sm font-medium text-bg">Hire employee</Link>} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Runtime">
          <ErrorNote error={h.error} />
          {rt && (
            <dl className="grid grid-cols-[140px_1fr] gap-y-1.5 text-sm">
              <dt className="text-muted">Gateway</dt><dd><Badge tone={statusTone(rt.connectionState)}>{rt.connectionState}</Badge> {rt.gatewayVersion && <Mono>OpenClaw {rt.gatewayVersion} · protocol {rt.protocolVersion}</Mono>}</dd>
              <dt className="text-muted">Model</dt><dd>{rt.defaultModel ? <Mono>{rt.defaultModel}</Mono> : "—"} {rt.modelReady === true ? <Badge tone="ok">ready</Badge> : rt.modelReady === false ? <Badge tone="err">not ready</Badge> : <Badge>unknown</Badge>}</dd>
              <dt className="text-muted">Billing route</dt><dd>{rt.providerMode}</dd>
              <dt className="text-muted">Checked</dt><dd><Mono>{fmtTime(rt.lastCheckedAt)}</Mono></dd>
            </dl>
          )}
        </Section>
        <Section title="Employees" actions={<Link className="text-sm underline" href="/employees">All</Link>}>
          {emps.data?.employees.length === 0 && <Empty>No employees yet.</Empty>}
          <ul className="grid gap-2 text-sm">
            {emps.data?.employees.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-2">
                <Link className="hover:underline" href={`/employees/${e.id}`}><span className="font-medium">{e.name}</span> <span className="text-muted">· {e.title}</span></Link>
                <Badge tone={statusTone(e.status)}>{e.status}</Badge>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Upcoming jobs" actions={<Link className="text-sm underline" href="/jobs">All jobs</Link>}>
          <ErrorNote error={jobs.error} />
          {jobs.data && upcoming.length === 0 && <Empty>No scheduled work.</Empty>}
          <ul className="grid gap-2 text-sm">
            {upcoming.map((j) => (
              <li key={j.id} className="grid">
                <span><span className="font-medium">{j.name}</span> <span className="text-muted">· {name(j.employeeId)}</span></span>
                <span className="text-xs text-muted">{describeSchedule(j.schedule)} · next <span className="font-mono">{fmtTime(j.nextRunAt)}</span></span>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Recent runs" actions={<Link className="text-sm underline" href="/activity">Activity</Link>}>
          <ErrorNote error={runs.error} />
          {runs.data && runs.data.runs.length === 0 && <Empty>No runs yet.</Empty>}
          <ul className="grid gap-2 text-sm">
            {runs.data?.runs.slice(0, 6).map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2">
                <Badge tone={statusTone(r.status)}>{r.status}</Badge>
                <span className="font-medium">{r.jobName ?? r.jobId}</span>
                <span className="text-muted">{name(r.employeeId)}</span>
                <Mono>{fmtTime(r.finishedAt)}</Mono>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}
