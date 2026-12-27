"use client";
import Link from "next/link";
import { Fragment, useState } from "react";
import { usePoll } from "./client-api";
import { Avatar, Badge, Empty, ErrorNote, PageHeader, Section, Stat, cx, fmtAgo, fmtTokens, humanStatus, statusTone } from "./ui";
import type { dashboard } from "@/server/services/dashboard";

type D = Awaited<ReturnType<typeof dashboard>>;
const money = (n: number | null | undefined) => (n === null || n === undefined ? "—" : n < 0.01 && n > 0 ? "<$0.01" : `$${n.toFixed(2)}`);

/** Daily budget meter: fill carries severity, the label always says the number. */
function BudgetMeter({ used, budget }: { used: number | null; budget: number }) {
  if (used === null) return <span className="text-xs text-faint">no usage data</span>;
  const pct = budget ? used / budget : 0;
  const tone = pct >= 1 ? "bg-err" : pct >= 0.8 ? "bg-warn" : "bg-fg";
  return (
    <span className="flex items-center gap-2" title={`${used.toLocaleString("en-US")} of ${budget.toLocaleString("en-US")} tokens today`}>
      <span className="h-1.5 w-24 overflow-hidden rounded-full bg-raised"><span className={cx("block h-full rounded-full", tone)} style={{ width: `${Math.min(100, Math.max(pct > 0 ? 3 : 0, pct * 100))}%` }} /></span>
      <span className={cx("text-xs tabular-nums", pct >= 1 ? "text-err" : pct >= 0.8 ? "text-warn" : "text-muted")}>{Math.round(pct * 100)}%{pct >= 1 ? " · paused" : ""}</span>
    </span>
  );
}

export function Dashboard() {
  const { data, error } = usePoll<D>("/api/dashboard", 15000);
  const [open, setOpen] = useState<string | null>(null);
  if (error && !data) return <><PageHeader title="Dashboard" /><ErrorNote error={error} /></>;
  if (!data) return <><PageHeader title="Dashboard" /><p className="text-sm text-muted">Loading…</p></>;
  const maxDept = Math.max(1, ...data.departments.map((d) => d.tokens30d));
  const kpiTotal = data.employees.reduce((a, e) => a + e.kpis.length, 0);
  const kpiLive = data.employees.reduce((a, e) => a + e.kpis.filter((k) => k.available).length, 0);
  return (
    <>
      <PageHeader title="Dashboard" subtitle="What your company did, what it cost and what it cannot measure yet. Every number comes from the work ledger or the OpenClaw runtime; nothing is estimated by Workforce." />
      <ErrorNote error={error} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Working now" value={data.counts.working} note={`of ${data.counts.employees} employees`} />
        <Stat label="Goals in progress" value={data.counts.activeGoals} />
        <Stat label="Tasks done" value={data.counts.doneTasks} note={`${data.counts.openTasks} open`} />
        <Stat label="Deliverables" value={data.counts.deliverables} />
        <Stat label="Open proposals" value={data.proposalsOpen} />
        <Stat label="Tokens today" value={fmtTokens(data.usage.today)} note={data.usage.available ? "all employees" : "runtime unavailable"} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Section title="Team">
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead><tr className="text-left text-xs text-faint"><th className="pb-2 font-normal">Employee</th><th className="pb-2 font-normal">Now</th><th className="pb-2 font-normal">Budget today</th><th className="pb-2 text-right font-normal">Tokens 7d</th><th className="pb-2 text-right font-normal">Cost 7d</th><th className="pb-2 text-right font-normal">Done</th><th className="pb-2 text-right font-normal">KPIs</th></tr></thead>
              <tbody>
                {data.employees.map((e) => (
                  <Fragment key={e.id}>
                    <tr className="border-t border-line">
                      <td className="py-2 pr-3"><Link href={`/employees/${e.id}`} className="flex items-center gap-2 hover:underline"><Avatar name={e.name} size={24} /><span className="min-w-0"><span className="block truncate font-medium">{e.name}</span><span className="block truncate text-xs text-faint">{e.title}</span></span></Link></td>
                      <td className="max-w-[200px] py-2 pr-3 text-xs">{e.working ? <span className="text-warn" title={e.working}>working · <span className="text-muted">{e.working}</span></span> : e.blocked ? <span className="text-err">{e.blocked} waiting on you</span> : e.queued ? <span className="text-muted">{e.queued} queued</span> : <span className="text-faint">idle</span>}</td>
                      <td className="py-2 pr-3"><BudgetMeter used={e.tokensToday} budget={e.budget} /></td>
                      <td className="py-2 text-right text-xs tabular-nums">{fmtTokens(e.tokens7d)}</td>
                      <td className="py-2 text-right text-xs tabular-nums">{money(e.cost7d)}</td>
                      <td className="py-2 text-right text-xs tabular-nums">{e.done}</td>
                      <td className="py-2 text-right"><button className="text-xs text-muted underline-offset-4 hover:text-fg hover:underline" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)}>{e.kpis.filter((k) => k.available).length}/{e.kpis.length}</button></td>
                    </tr>
                    {open === e.id && (
                      <tr><td colSpan={7} className="pb-3">
                        <ul className="grid gap-1.5 rounded-xl bg-bg p-3 sm:grid-cols-2">
                          {e.kpis.map((k, i) => (
                            <li key={i} className="text-xs">
                              <div className="flex items-baseline gap-2"><span className="font-medium">{k.name}</span>{k.target && <span className="text-faint">target {k.target}</span>}</div>
                              {k.available ? <div><span className="text-base font-semibold tabular-nums">{k.value?.toLocaleString("en-US")}</span> <span className="text-faint">{k.note}</span></div>
                                : <div className="text-muted">No data · {k.note.replace(/^No data yet: /, "")}</div>}
                            </li>
                          ))}
                          {e.kpis.length === 0 && <li className="text-xs text-faint">No KPIs set. Add them in Company.</li>}
                        </ul>
                      </td></tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[11px] text-faint">Budget: tokens used today against each employee&apos;s daily limit; new work waits until tomorrow when it is reached. {data.usage.costNote}</p>
        </Section>

        <div className="grid content-start gap-4">
          <Section title="Tokens by department · 30 days">
            {!data.usage.available && <p className="text-sm text-muted">Usage is unavailable: {data.usage.error}</p>}
            <ul className="grid gap-2.5">
              {[...data.departments].sort((a, b) => b.tokens30d - a.tokens30d).map((d) => (
                <li key={d.key} title={`${d.name}: ${d.tokens30d.toLocaleString("en-US")} tokens, ${money(d.cost30d)} at list price, ${d.people} people`}>
                  <div className="mb-1 flex items-baseline justify-between text-xs"><span>{d.name} <span className="text-faint">· {d.people}</span></span><span className="text-muted tabular-nums">{fmtTokens(d.tokens30d)}</span></div>
                  <div className="h-2 rounded-full bg-raised"><div className="h-full rounded-full bg-fg" style={{ width: `${d.tokens30d ? Math.max(2, (d.tokens30d / maxDept) * 100) : 0}%` }} /></div>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex items-baseline justify-between border-t border-line pt-3 text-sm"><span className="text-muted">Total 30 days</span><span className="font-semibold tabular-nums">{fmtTokens(data.usage.tokens30d)} · {money(data.usage.cost30d)}</span></div>
          </Section>
          <Section title="What the company cannot see yet">
            <p className="mb-3 text-xs text-muted">{kpiLive} of {kpiTotal} KPIs have a real data source today. The rest need a tool Workforce does not connect yet, so they show no data instead of a guess.</p>
            {data.missingIntegrations.length === 0 && <p className="text-sm text-muted">Every KPI is measured by Workforce.</p>}
            <ul className="grid gap-2">
              {data.missingIntegrations.map((m) => (
                <li key={m.key} className="rounded-xl bg-bg px-3 py-2 text-xs">
                  <div className="font-medium">{m.label}</div>
                  <div className="mt-0.5 text-muted">{m.kpis.length} KPI{m.kpis.length === 1 ? "" : "s"} waiting · {m.people.join(", ")}</div>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <Section title="Recent deliverables">
          {data.deliverables.length === 0 && <Empty>No deliverables yet.</Empty>}
          <ul className="grid grid-cols-1 gap-2 text-sm">
            {data.deliverables.map((d) => (
              <li key={d.id}><Link href={d.goalId ? `/work/${d.goalId}#task-${d.taskId}` : "/work"} className="block rounded-xl px-2 py-1.5 hover:bg-bg">
                <span className="block truncate">{d.title}</span><span className="text-xs text-faint">{d.employee} · {fmtAgo(d.createdAt)}{d.structured ? "" : " · unstructured"}</span>
              </Link></li>
            ))}
          </ul>
        </Section>
        <Section title="Decisions">
          {data.decisions.length === 0 && <Empty>No decisions yet.</Empty>}
          <ul className="grid grid-cols-1 gap-2 text-xs">
            {data.decisions.map((d) => (
              <li key={d.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2"><span className="min-w-0"><span className="font-medium">{d.actorName === "founder" ? "You" : d.actorName}</span> <span className="text-muted">{humanStatus(d.decision)} {d.subjectType}</span>{d.note && <span className="block truncate text-faint">{d.note}</span>}</span><span className="whitespace-nowrap text-faint">{fmtAgo(d.createdAt)}</span></li>
            ))}
          </ul>
        </Section>
        <Section title="Goals">
          {data.goals.length === 0 && <Empty>No goals yet.</Empty>}
          <ul className="grid grid-cols-1 gap-2 text-sm">
            {data.goals.map((g) => (
              <li key={g.id}><Link href={`/work/${g.id}`} className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-bg"><span className="min-w-0 flex-1 truncate">{g.title}</span><span className="text-xs text-faint tabular-nums">{g.done}/{g.tasks}</span><Badge tone={statusTone(g.status)}>{humanStatus(g.status)}</Badge></Link></li>
            ))}
          </ul>
        </Section>
      </div>
      <p className="mt-6 text-xs text-faint">Engine {data.engine.started ? `running · ${data.engine.ticks} ticks` : "stopped"}.</p>
    </>
  );
}
