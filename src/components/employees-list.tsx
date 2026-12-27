"use client";
import Link from "next/link";
import { usePoll } from "./client-api";
import { Badge, Empty, ErrorNote, Mono, PageHeader, fmtTime, initials, statusTone } from "./ui";
import type { Employee, Job } from "@/domain/types";

export function EmployeesList() {
  const { data, error } = usePoll<{ employees: Employee[] }>("/api/employees", 10000);
  const jobs = usePoll<{ jobs: Job[] }>("/api/jobs", 30000);
  const nextJob = (id: string) =>
    (jobs.data?.jobs ?? []).filter((j) => j.employeeId === id && j.enabled && j.nextRunAt).sort((a, b) => a.nextRunAt!.localeCompare(b.nextRunAt!))[0];
  return (
    <>
      <PageHeader title="Employees" subtitle="Persistent OpenClaw agents with their own workspace, memory and permissions."
        actions={<Link href="/employees/new" className="inline-flex h-8 items-center rounded-[2px] border border-fg bg-fg px-3 text-sm font-medium text-bg">Hire employee</Link>} />
      <ErrorNote error={error} />
      {data && data.employees.length === 0 && <Empty>No employees yet. <Link className="underline" href="/employees/new">Hire your first employee</Link>.</Empty>}
      {data && data.employees.length > 0 && (
        <div className="overflow-x-auto border border-line bg-surface">
          <table className="w-full text-sm">
            <thead className="border-b border-line text-left text-xs text-muted">
              <tr><th className="px-4 py-2 font-medium">Name</th><th className="px-4 py-2 font-medium">Status</th><th className="px-4 py-2 font-medium">Next job</th><th className="px-4 py-2 font-medium">Agent ID</th><th /></tr>
            </thead>
            <tbody>
              {data.employees.map((e) => {
                const nj = nextJob(e.id);
                return (
                  <tr key={e.id} className="border-b border-line last:border-0">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span aria-hidden className="flex h-8 w-8 items-center justify-center border border-fg text-xs font-semibold">{initials(e.name)}</span>
                        <div><div className="font-medium">{e.name}</div><div className="text-muted">{e.title}</div></div>
                      </div>
                    </td>
                    <td className="px-4 py-3"><Badge tone={statusTone(e.status)}>{e.status}</Badge></td>
                    <td className="px-4 py-3">{nj ? <><div>{nj.name}</div><Mono>{fmtTime(nj.nextRunAt)}</Mono></> : <span className="text-muted">—</span>}</td>
                    <td className="px-4 py-3"><Mono>{e.runtimeAgentId}</Mono></td>
                    <td className="px-4 py-3 text-right"><Link className="underline" href={`/employees/${e.id}`}>Open</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
