"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { INTEGRATIONS, WORKFORCE_METRICS } from "@workforce/company";
import { apiFetch, ApiError, usePoll } from "./client-api";
import { Avatar, Badge, Button, Empty, ErrorNote, Mono, Page, Section, cx, fmtAgo, fmtTime, fmtTokens, humanStatus, statusTone } from "./ui";
import { Chat } from "./chat";
import { JobsPanel } from "./jobs-panel";
import { ActivityList } from "./activity-list";
import { ToolsPanel } from "./tools-panel";
import type { Employee } from "@/domain/types";

const TABS = ["Chat", "Work", "Jobs", "Activity", "Profile", "Tools"] as const;
type Task = { id: string; goalId: string | null; kind: string; title: string; status: string; resultSummary: string | null; blockedReason: string | null; inputTokens: number | null; outputTokens: number | null; updatedAt: string };

function WorkTab({ employee }: { employee: Employee }) {
  const { data, error } = usePoll<{ tasks: Task[] }>(`/api/tasks?employeeId=${employee.id}`, 6000);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="text-sm text-muted">Loading…</p>;
  if (!data.tasks.length) return <Empty>{employee.name} has no tasks yet. Tasks come from goals the Chief of Staff plans.</Empty>;
  return (
    <ul className="grid gap-2">
      {data.tasks.map((t) => (
        <li key={t.id}>
          <Link href={t.goalId ? `/work/${t.goalId}#task-${t.id}` : "/work"} className="grid gap-1 rounded-2xl border border-line bg-surface px-4 py-3 hover:border-muted">
            <span className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-sm font-medium">{t.title}</span><Badge tone={statusTone(t.status)}>{humanStatus(t.status)}</Badge></span>
            {(t.resultSummary || t.blockedReason) && <span className="line-clamp-2 text-xs text-muted">{t.blockedReason ?? t.resultSummary}</span>}
            <span className="text-[11px] text-faint">{t.kind} · {fmtAgo(t.updatedAt)}{t.inputTokens ? ` · ${fmtTokens((t.inputTokens ?? 0) + (t.outputTokens ?? 0))} tokens` : ""}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ProfileTab({ e, onArchived }: { e: Employee; onArchived: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Section title="Mission"><p className="text-sm whitespace-pre-wrap">{e.mission}</p>
        {e.responsibilities.length > 0 && <ul className="mt-3 grid list-disc gap-1 pl-5 text-sm text-muted">{e.responsibilities.map((r, i) => <li key={i}>{r}</li>)}</ul>}
      </Section>
      <Section title="How they are measured">
        {e.kpis.length === 0 && <p className="text-sm text-muted">No KPIs set.</p>}
        <ul className="grid gap-2">
          {e.kpis.map((k, i) => (
            <li key={i} className="rounded-xl bg-bg px-3 py-2 text-sm">
              <div className="flex items-baseline justify-between gap-2"><span className="font-medium">{k.name}</span>{k.target && <span className="text-xs text-faint">{k.target}</span>}</div>
              <div className="text-xs text-muted">{k.source.kind === "workforce" ? `Measured by Workforce: ${WORKFORCE_METRICS[k.source.metric]}` : `No data until connected: ${INTEGRATIONS[k.source.integration]}`}</div>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-faint">Live values are on the <Link href="/dashboard" className="underline underline-offset-4">Dashboard</Link>. Daily budget: {e.dailyTokenBudget ? `${e.dailyTokenBudget.toLocaleString("en-US")} tokens` : "company default"}.</p>
      </Section>
      <Section title="Runtime">
        <dl className="grid grid-cols-[120px_1fr] gap-y-1.5 text-sm">
          <dt className="text-muted">Agent</dt><dd><Mono>{e.runtimeAgentId}</Mono></dd>
          <dt className="text-muted">Status</dt><dd><Badge tone={statusTone(e.status)}>{e.status}</Badge> {e.statusDetail && <span className="text-xs text-muted">{e.statusDetail}</span>}</dd>
          <dt className="text-muted">Hired</dt><dd className="text-sm">{fmtTime(e.createdAt)}</dd>
        </dl>
      </Section>
      <Section title="Changes">
        <p className="text-sm text-muted">Role, reporting line, KPIs, colleagues, budget and jobs are edited in the org chart, so the whole company stays consistent.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href="/company" className="inline-flex h-9 items-center rounded-full border border-line px-4 text-sm hover:bg-raised">Edit in Company</Link>
          {e.status !== "archived" && (confirm
            ? <Button variant="danger" disabled={busy} onClick={async () => { setBusy(true); try { await apiFetch(`/api/employees/${e.id}`, { method: "DELETE" }); onArchived(); } catch (x) { setErr(x as ApiError); } finally { setBusy(false); } }}>Confirm archive</Button>
            : <Button variant="ghost" onClick={() => setConfirm(true)}>Archive {e.name}…</Button>)}
        </div>
        {confirm && <p className="mt-2 text-xs text-muted">Pauses their jobs and revokes colleague access. Their OpenClaw workspace and history are kept.</p>}
        <div className="mt-2"><ErrorNote error={err} /></div>
      </Section>
    </div>
  );
}

export function EmployeeDetail({ id }: { id: string }) {
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number]>("Chat");
  const { data, error, refresh } = usePoll<{ employee: Employee }>(`/api/employees/${id}`, 10000);
  const all = usePoll<{ employees: Employee[] }>("/api/employees?includeArchived=1", 30000);
  const [busy, setBusy] = useState(false);
  const [opError, setOpError] = useState<ApiError | null>(null);
  const e = data?.employee;
  if (error && !e) return <Page><ErrorNote error={error} /></Page>;
  if (!e) return <Page><p className="text-sm text-muted">Loading…</p></Page>;
  const colleagues = (all.data?.employees ?? []).filter((x) => x.id !== e.id);
  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-20 border-b border-line bg-bg/90 backdrop-blur md:top-0">
        <div className="mx-auto flex w-full max-w-[1100px] flex-wrap items-center gap-3 px-4 py-2.5 md:px-8">
          <Avatar name={e.name} size={32} />
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold">{e.name}</h1>
            <p className="truncate text-xs text-muted">{e.title}{e.status !== "ready" ? ` · ${e.status}` : ""}</p>
          </div>
          <div role="tablist" aria-label={`${e.name} sections`} className="scroll-thin ml-auto flex overflow-x-auto rounded-full border border-line p-0.5 text-xs">
            {TABS.map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                className={cx("rounded-full px-3 py-1.5 whitespace-nowrap", tab === t ? "bg-fg font-medium text-bg" : "text-muted hover:text-fg")}>{t}</button>
            ))}
          </div>
        </div>
      </header>
      {e.statusDetail && e.status !== "ready" && e.status !== "archived" && (
        <div className="mx-auto mt-3 flex w-full max-w-[780px] flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-sm">
          <span>{e.statusDetail}</span>
          {e.status === "degraded" && <Button size="sm" disabled={busy} onClick={async () => { setBusy(true); setOpError(null); try { await apiFetch(`/api/employees/${e.id}/reconcile`, { method: "POST", body: {} }); await refresh(); } catch (x) { setOpError(x as ApiError); } finally { setBusy(false); } }}>Retry setup</Button>}
          <ErrorNote error={opError} />
        </div>
      )}
      {tab === "Chat" ? <Chat employee={e} colleagues={colleagues} /> : (
        <Page>
          {tab === "Work" && <WorkTab employee={e} />}
          {tab === "Jobs" && <JobsPanel employeeId={e.id} />}
          {tab === "Activity" && <ActivityList employeeId={e.id} />}
          {tab === "Profile" && <ProfileTab e={e} onArchived={() => { router.push("/"); router.refresh(); }} />}
          {tab === "Tools" && <ToolsPanel employee={e} colleagues={colleagues} />}
        </Page>
      )}
    </div>
  );
}
