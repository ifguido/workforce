"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch, ApiError, usePoll } from "./client-api";
import { Avatar, Badge, Button, Empty, ErrorNote, PageHeader, Section, Textarea, cx, fmtAgo, fmtTime, fmtTokens, humanStatus, statusTone } from "./ui";
import { Markdown } from "./markdown";
import type { Inbox, NavState } from "@/server/services/nav";

type GoalRow = { id: string; title: string; status: string; origin: string; createdAt: string; updatedAt: string; work: number; done: number; coordinatorId: string | null };
type Proposal = {
  id: string; title: string; kind: string; status: string; priority: string | null; authorId: string | null; targetEmployeeId: string | null; goalId: string | null; createdAt: string;
  body: { problem?: string; why?: string; impact?: string; needs?: Array<{ from: string; what: string }>; validation?: string };
  triage: { recommendation?: string; rationale?: string; priority?: string } | null;
};

function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const run = async (key: string, f: () => Promise<unknown>, after?: () => void) => {
    setBusy(key); setError(null);
    try { await f(); after?.(); } catch (e) { setError(e as ApiError); } finally { setBusy(null); }
  };
  return { busy, error, run };
}

type Source = { taskId: string; taskTitle: string; goalId: string | null } | null;

const KIND_VERB: Record<string, string> = {
  issue: "found a problem",
  initiative: "proposes an initiative",
  feature_request: "asks for a feature",
  recommendation: "has advice",
};
const RECOMMENDS: Record<string, string> = { approve: "recommends approving", reject: "recommends rejecting", clarify: "wants more detail first" };

/** The full report an employee wrote, readable in place. */
export function ReportViewer({ taskId, author, onClose }: { taskId: string; author: string; onClose: () => void }) {
  const { data, error } = usePoll<{ task: { title: string; goalId: string | null; status: string }; deliverables: Array<{ id: string; contentMd: string }> }>(`/api/tasks/${taskId}`, 60_000);
  const doc = data?.deliverables[0];
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`${author}'s report`}>
      <button className="absolute inset-0 bg-black/60" aria-label="Close" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-[760px] flex-col border-l border-line bg-bg shadow-2xl">
        <header className="flex items-start gap-3 border-b border-line px-5 py-4">
          <Avatar name={author} size={32} />
          <div className="min-w-0 flex-1">
            <div className="text-xs text-muted">{author}&apos;s report</div>
            <h2 className="truncate font-semibold">{data?.task.title ?? "Loading…"}</h2>
          </div>
          {data?.task.goalId && <Link href={`/work/${data.task.goalId}#task-${taskId}`} className="text-xs text-muted underline underline-offset-4 hover:text-fg">Open in the goal</Link>}
          <button onClick={onClose} className="rounded-full px-2 text-lg leading-none text-muted hover:text-fg" aria-label="Close">×</button>
        </header>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <ErrorNote error={error} />
          {doc ? <Markdown text={doc.contentMd} /> : data && <Empty>{author} did not write a report for this task.</Empty>}
        </div>
      </div>
    </div>
  );
}

export function ProposalCard({ p, author, onDone, highlight, coordinator }: {
  p: Proposal | Inbox["proposals"][number]; author: string; onDone: () => void; highlight?: boolean; coordinator?: { id: string; name: string } | null;
}) {
  const { busy, error, run } = useAction();
  const [note, setNote] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [reading, setReading] = useState(false);
  const body = "body" in p ? p.body : {};
  const triage = p.triage;
  const source = ("source" in p ? p.source : null) as Source;
  const authorTitle = "authorTitle" in p ? p.authorTitle : null;
  const awaiting = !("status" in p) || p.status === "awaiting_founder";
  const first = author.split(" ")[0];
  const hasDetails = Boolean(body.why || body.impact || body.validation || body.needs?.length);
  const decide = (decision: "approve" | "reject") => run(decision, () => apiFetch(`/api/proposals/${p.id}/decision`, { method: "POST", body: { decision, note: note.trim() || undefined } }), onDone);
  const ask = coordinator ? `/employees/${coordinator.id}?draft=${encodeURIComponent(`About ${first}'s proposal "${p.title}": `)}` : null;
  return (
    <article id={`proposal-${p.id}`} className={cx("rounded-2xl border bg-surface p-4", highlight ? "border-fg" : "border-line")}>
      <header className="flex flex-wrap items-center gap-2.5">
        <Avatar name={author} size={28} />
        <div className="min-w-0 flex-1 text-sm">
          <span className="font-semibold">{author}</span> <span className="text-muted">{KIND_VERB[p.kind] ?? "has a proposal"}</span>
          <div className="text-xs text-faint">{authorTitle ? `${authorTitle} · ` : ""}{fmtAgo(p.createdAt)}</div>
        </div>
        {p.priority === "high" && <Badge tone="warn">high priority</Badge>}
        {p.priority && p.priority !== "high" && <span className="text-[11px] text-muted">{p.priority} priority</span>}
        {"status" in p && <Badge tone={statusTone(p.status)}>{humanStatus(p.status)}</Badge>}
      </header>
      <h3 className="mt-3 text-[15px] font-semibold">{p.title}</h3>
      {body.problem && <p className="mt-1 text-sm text-muted">{body.problem}</p>}
      {source && (
        <button onClick={() => setReading(true)}
          className="mt-3 flex w-full items-center gap-3 rounded-xl border border-line bg-bg px-3 py-2.5 text-left hover:border-muted">
          <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-raised text-xs font-semibold text-muted">DOC</span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">Read {first}&apos;s report</span>
            <span className="block truncate text-xs text-muted">{source.taskTitle}: what {first} found, with the evidence</span>
          </span>
          <span className="text-xs text-muted">Open</span>
        </button>
      )}
      {triage?.recommendation && (
        <p className="mt-3 text-sm"><span className="font-medium">{coordinator?.name ?? "Chief of Staff"} {RECOMMENDS[triage.recommendation] ?? triage.recommendation}.</span>{triage.rationale && <span className="text-muted"> {triage.rationale}</span>}</p>
      )}
      {hasDetails && (
        <details className="group mt-3 text-sm">
          <summary className="cursor-pointer list-none text-xs text-muted select-none hover:text-fg"><span className="group-open:hidden">Show details</span><span className="hidden group-open:inline">Hide details</span></summary>
          <dl className="mt-2 grid gap-2 sm:grid-cols-2">
            {body.why && <div><dt className="text-xs text-faint">Why it matters</dt><dd>{body.why}</dd></div>}
            {body.impact && <div><dt className="text-xs text-faint">Expected impact</dt><dd>{body.impact}</dd></div>}
            {body.needs && body.needs.length > 0 && <div className="sm:col-span-2"><dt className="text-xs text-faint">Who needs to do what</dt><dd><ul className="grid gap-1">{body.needs.map((n, i) => <li key={i}><span className="font-medium">{n.from}:</span> <span className="text-muted">{n.what}</span></li>)}</ul></dd></div>}
            {body.validation && <div className="sm:col-span-2"><dt className="text-xs text-faint">How we will know it worked</dt><dd>{body.validation}</dd></div>}
          </dl>
        </details>
      )}
      {awaiting && (
        <div className="mt-4 grid gap-2">
          {rejecting && <Textarea rows={2} placeholder="Why not? (optional, the author sees it)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" disabled={busy !== null} onClick={() => decide("approve")}>{busy === "approve" ? "Approving…" : "Approve · becomes a goal"}</Button>
            {rejecting
              ? <Button size="sm" variant="danger" disabled={busy !== null} onClick={() => decide("reject")}>Reject</Button>
              : <Button size="sm" variant="ghost" onClick={() => setRejecting(true)}>Reject…</Button>}
            {ask && <Link href={ask} className="ml-auto text-sm text-muted underline underline-offset-4 hover:text-fg">Ask {coordinator!.name} about it</Link>}
          </div>
        </div>
      )}
      {"goalId" in p && p.goalId && <Link className="mt-3 inline-block text-xs underline underline-offset-4" href={`/work/${p.goalId}`}>Open the goal</Link>}
      <div className="mt-2"><ErrorNote error={error} /></div>
      {reading && source && <ReportViewer taskId={source.taskId} author={author} onClose={() => setReading(false)} />}
    </article>
  );
}

export function WorkPage() {
  const params = useSearchParams();
  const focus = params.get("proposal");
  const inbox = usePoll<Inbox>("/api/inbox", 5000);
  const goals = usePoll<{ goals: GoalRow[] }>("/api/goals", 6000);
  const proposals = usePoll<{ proposals: Proposal[] }>("/api/proposals", 10000);
  const nav = usePoll<NavState>("/api/nav", 20000);
  const [filter, setFilter] = useState<"live" | "done" | "all">("live");
  const { busy, error, run } = useAction();
  const nameOf = (id: string | null) => nav.data?.employees.find((e) => e.id === id)?.name ?? (id ? "former employee" : "you");
  const refresh = () => { void inbox.refresh(); void goals.refresh(); void proposals.refresh(); };
  useEffect(() => { if (focus) document.getElementById(`proposal-${focus}`)?.scrollIntoView({ block: "center" }); }, [focus, inbox.data]);

  const ib = inbox.data;
  const live = ["planning", "awaiting_approval", "active", "reviewing", "paused", "needs_input"];
  const list = (goals.data?.goals ?? []).filter((g) => filter === "all" || (filter === "live" ? live.includes(g.status) : !live.includes(g.status)));
  const decisions = (ib?.plans.length ?? 0) + (ib?.proposals.length ?? 0) + (ib?.review.length ?? 0);

  return (
    <>
      <PageHeader title="Work" subtitle="Your team plans and does the work. You approve plans, decide on proposals and review what comes back."
        actions={<Link href="/" className="inline-flex h-9 items-center rounded-full bg-fg px-4 text-sm font-medium text-bg">New goal</Link>} />
      <ErrorNote error={inbox.error ?? error} />
      <div className="grid gap-8">
        <section>
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">Needs your decision {decisions > 0 && <span className="rounded-full bg-fg px-1.5 text-[11px] text-bg tabular-nums">{decisions}</span>}</h2>
          {ib && decisions === 0 && <Empty>{ib.blocked.length ? "No plans or proposals to decide. The blocked work below still needs you." : "Nothing is waiting for you."}</Empty>}
          <div className="grid gap-3">
            {ib?.plans.map((p) => (
              <article key={p.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-4">
                <span className="rounded-full bg-raised px-2 py-0.5 text-[11px] font-medium">Plan to approve</span>
                <Link href={`/work/${p.id}`} className="min-w-0 flex-1 font-medium hover:underline">{p.title}</Link>
                <span className="text-xs text-muted">{p.total} tasks by {p.coordinator}</span>
                <Link href={`/work/${p.id}`} className="text-sm underline underline-offset-4">Review</Link>
                <Button size="sm" variant="primary" disabled={busy !== null} onClick={() => run(p.id, () => apiFetch(`/api/goals/${p.id}/actions`, { method: "POST", body: { action: "approve" } }), refresh)}>Approve</Button>
              </article>
            ))}
            {ib?.proposals.map((p) => <ProposalCard key={p.id} p={p} author={p.author} onDone={refresh} highlight={focus === p.id} coordinator={nav.data?.coordinator} />)}
            {ib?.review.map((t) => (
              <article key={t.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-4">
                <Badge tone="err">{humanStatus(t.status)}</Badge>
                <Link href={`/work/${t.goalId}#task-${t.id}`} className="min-w-0 flex-1 font-medium hover:underline">{t.title}</Link>
                <span className="text-xs text-muted">{t.assignee}</span>
                {t.reason && <p className="basis-full text-sm text-muted">{t.reason}</p>}
              </article>
            ))}
          </div>
        </section>

        {ib && ib.blocked.length > 0 && (
          <section className="rounded-2xl border border-warn/60 bg-warn/5 p-4">
            <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-warn"><span aria-hidden className="size-2 rounded-full bg-warn" />Blocked on something only you can give <span className="rounded-full bg-warn px-1.5 text-[11px] text-bg tabular-nums">{ib.blocked.length}</span></h2>
            <p className="mb-3 text-xs text-muted">The work went as far as it could. Open the task to add what is missing and run it again, or tell the Chief of Staff in chat (for example, &quot;access works now&quot;) and they restart it. You can also accept it as it is.</p>
            <ul className="grid gap-2">
              {ib.blocked.map((t) => (
                <li key={t.id} className="rounded-2xl border border-line bg-surface px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2"><Link href={`/work/${t.goalId}#task-${t.id}`} className="font-medium hover:underline">{t.title}</Link><span className="text-xs text-muted">{t.assignee}</span></div>
                  {t.reason && <p className="mt-1 text-sm text-muted">{t.reason}</p>}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Goals</h2>
            <div role="tablist" className="flex rounded-full border border-line p-0.5 text-xs">
              {(["live", "done", "all"] as const).map((f) => (
                <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)} className={cx("rounded-full px-3 py-1", filter === f ? "bg-fg text-bg" : "text-muted hover:text-fg")}>{f === "live" ? "In progress" : f === "done" ? "Finished" : "All"}</button>
              ))}
            </div>
          </div>
          {goals.data && list.length === 0 && <Empty>{filter === "live" ? "No goals in progress. Give the company one from Home." : "Nothing here yet."}</Empty>}
          <ul className="grid gap-2">
            {list.map((g) => (
              <li key={g.id}>
                <Link href={`/work/${g.id}`} className="grid gap-2 rounded-2xl border border-line bg-surface px-4 py-3 hover:border-muted">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-medium">{g.title}</span>
                    {g.origin === "proposal" && <span className="text-[11px] text-faint">from a proposal</span>}
                    <Badge tone={statusTone(g.status)}>{humanStatus(g.status)}</Badge>
                  </span>
                  <span className="flex items-center gap-3 text-xs text-muted">
                    <span className="tabular-nums">{g.done}/{g.work} tasks done</span>
                    <span>{nameOf(g.coordinatorId)}</span>
                    <span className="ml-auto">{fmtAgo(g.updatedAt)}</span>
                  </span>
                  {g.work > 0 && <span className="h-1 overflow-hidden rounded-full bg-raised"><span className="block h-full rounded-full bg-fg" style={{ width: `${Math.round((g.done / g.work) * 100)}%` }} /></span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className="mb-1 text-sm font-semibold">All proposals</h2>
          <p className="mb-3 text-xs text-muted">Initiatives, feature requests, issues and cross-team advice raised by your employees. Advice to a colleague is delivered straight to them.</p>
          {proposals.data && proposals.data.proposals.length === 0 && <Empty>No proposals yet. Employees raise them while they work.</Empty>}
          <ul className="grid gap-1">
            {proposals.data?.proposals.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-surface">
                <span className="w-28 shrink-0 text-xs text-muted">{humanStatus(p.kind)}</span>
                <span className="min-w-0 flex-1 truncate">{p.title}</span>
                <span className="text-xs text-faint">{nameOf(p.authorId)}{p.targetEmployeeId ? ` → ${nameOf(p.targetEmployeeId)}` : ""}</span>
                <Badge tone={statusTone(p.status)}>{humanStatus(p.status)}</Badge>
                {p.goalId && <Link href={`/work/${p.goalId}`} className="text-xs underline underline-offset-4">goal</Link>}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

// ---------- goal detail ----------

type Task = {
  id: string; kind: string; title: string; detail: string; status: string; assigneeId: string; requesterId: string | null; dependsOnJson: string; position: number; attempts: number;
  runId: string | null; resultSummary: string | null; blockedReason: string | null; inputTokens: number | null; outputTokens: number | null; costUsd: string | null; startedAt: string | null; finishedAt: string | null; createdAt: string;
};
type Deliverable = { id: string; taskId: string; employeeId: string; title: string; contentMd: string; structured: boolean; runId: string | null; createdAt: string };
type GoalDetailData = {
  goal: { id: string; title: string; detail: string; status: string; origin: string; summary: string | null; coordinatorId: string | null; createdAt: string; completedAt: string | null };
  tasks: Task[]; deliverables: Deliverable[];
  decisions: Array<{ id: string; decision: string; actor: string; note: string | null; createdAt: string; subjectType: string }>;
  events: Array<{ id: string; at: string; type: string; message: string }>;
  proposal: { id: string; title: string; status: string; authorId: string | null } | null;
};

const KIND_LABEL: Record<string, string> = { plan: "Plan", work: "Task", review: "Review", triage: "Triage", validate: "Validation" };

function TaskCard({ t, index, byId, nameOf, deliverable, onChanged }: { t: Task; index: number; byId: Map<string, number>; nameOf: (id: string | null) => string; deliverable?: Deliverable; onChanged: () => void }) {
  const [open, setOpen] = useState(() => typeof window !== "undefined" && window.location.hash === `#task-${t.id}`);
  const [transcript, setTranscript] = useState<Array<{ id: string; role: string; text: string }> | null>(null);
  const [info, setInfo] = useState("");
  const { busy, error, run } = useAction();
  const deps = (JSON.parse(t.dependsOnJson) as string[]).map((d) => byId.get(d)).filter((n): n is number => n !== undefined);
  const act = (action: string, note?: string) => run(action, () => apiFetch(`/api/tasks/${t.id}/actions`, { method: "POST", body: { action, ...(note ? { note } : {}) } }), () => { setInfo(""); onChanged(); });
  const tokens = (t.inputTokens ?? 0) + (t.outputTokens ?? 0);
  return (
    <li id={`task-${t.id}`} className={cx("rounded-2xl border bg-surface", open ? "border-muted" : "border-line")}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-left">
        <span className="w-6 shrink-0 text-xs text-faint tabular-nums">{t.kind === "work" ? `#${index}` : ""}</span>
        <Avatar name={nameOf(t.assigneeId)} size={26} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{t.title}</span>
          <span className="block truncate text-xs text-muted">{KIND_LABEL[t.kind] ?? t.kind} · {nameOf(t.assigneeId)}{deps.length ? ` · after #${deps.join(", #")}` : ""}{t.attempts > 1 ? ` · attempt ${t.attempts}` : ""}</span>
        </span>
        {tokens > 0 && <span className="hidden text-xs text-faint tabular-nums sm:inline">{fmtTokens(tokens)} tok</span>}
        <Badge tone={statusTone(t.status)}>{humanStatus(t.status)}</Badge>
      </button>
      {open && (
        <div className="grid gap-4 border-t border-line px-4 py-4 text-sm">
          <div><div className="mb-1 text-xs text-faint">Brief</div><p className="whitespace-pre-wrap text-muted">{t.detail}</p></div>
          {t.resultSummary && <div><div className="mb-1 text-xs text-faint">Result</div><p>{t.resultSummary}</p></div>}
          {t.blockedReason && <div className="rounded-xl bg-bg px-3 py-2"><div className="text-xs text-faint">{t.status === "blocked" ? "Blocked because" : "Why it needs you"}</div><p className="text-err">{t.blockedReason}</p></div>}
          {deliverable && (
            <div>
              <div className="mb-1 flex items-center gap-2 text-xs text-faint">Deliverable {deliverable.runId && <span className="font-mono" title="OpenClaw run id">run {deliverable.runId.slice(-12)}</span>}</div>
              <div className="max-h-[520px] overflow-y-auto rounded-xl border border-line bg-bg px-4 py-3 scroll-thin"><Markdown text={deliverable.contentMd} /></div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            {t.startedAt && <span>started {fmtTime(t.startedAt)}</span>}
            {t.finishedAt && <span>· finished {fmtTime(t.finishedAt)}</span>}
            {tokens > 0 && <span>· {tokens.toLocaleString("en-US")} tokens{t.costUsd ? ` · ≈ $${Number(t.costUsd).toFixed(3)} at list price` : ""}</span>}
          </div>
          {t.status === "blocked" && t.attempts < 3 && (
            <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); if (info.trim()) void act("retry", info.trim()); }}>
              <label className="text-xs text-faint" htmlFor={`info-${t.id}`}>Give {nameOf(t.assigneeId)} what is missing and run it again</label>
              <Textarea id={`info-${t.id}`} rows={3} value={info} onChange={(e) => setInfo(e.target.value)} maxLength={2000} placeholder="Paste the numbers, a link, or a decision. Facts only: it is added to the brief." />
              <div><Button size="sm" variant="primary" type="submit" disabled={!info.trim() || busy !== null}>Send and run again</Button></div>
            </form>
          )}
          <div className="flex flex-wrap gap-2">
            {(t.status === "needs_review" || t.status === "blocked") && <Button size="sm" variant={t.status === "blocked" ? "secondary" : "primary"} disabled={busy !== null} onClick={() => act("accept")}>Accept as is</Button>}
            {["needs_review", "blocked", "failed", "cancelled"].includes(t.status) && <Button size="sm" disabled={busy !== null} onClick={() => act("retry")}>Run again</Button>}
            {["queued", "running", "proposed"].includes(t.status) && <Button size="sm" variant="danger" disabled={busy !== null} onClick={() => act("cancel")}>Cancel task</Button>}
            {t.runId && (
              <Button size="sm" variant="ghost" onClick={async () => {
                if (transcript) { setTranscript(null); return; }
                try { const r = await apiFetch<{ messages: Array<{ id: string; role: string; text: string }> }>(`/api/tasks/${t.id}/transcript`); setTranscript(r.messages); } catch (e) { void e; }
              }}>{transcript ? "Hide transcript" : "Show runtime transcript"}</Button>
            )}
          </div>
          <ErrorNote error={error} />
          {transcript && (
            <div className="grid max-h-[480px] gap-3 overflow-y-auto rounded-xl border border-line bg-bg p-3 text-xs scroll-thin">
              {transcript.filter((m) => m.text).map((m) => (
                <div key={m.id}><div className="mb-0.5 font-medium text-muted">{m.role === "user" ? "Workforce → employee" : m.role === "assistant" ? nameOf(t.assigneeId) : m.role}</div><div className="whitespace-pre-wrap">{m.text}</div></div>
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export function GoalDetail({ id }: { id: string }) {
  const router = useRouter();
  const { data, error, refresh } = usePoll<GoalDetailData>(`/api/goals/${id}`, 4000);
  const nav = usePoll<NavState>("/api/nav", 20000);
  const { busy, error: actError, run } = useAction();
  const [replanning, setReplanning] = useState(false);
  const [note, setNote] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const nameOf = (eid: string | null) => nav.data?.employees.find((e) => e.id === eid)?.name ?? (eid ? "former employee" : "you");
  if (error && !data) return <ErrorNote error={error} />;
  if (!data) return <p className="text-sm text-muted">Loading…</p>;
  const { goal, tasks, deliverables } = data;
  const act = (action: string, extra: Record<string, unknown> = {}) => run(action, () => apiFetch(`/api/goals/${id}/actions`, { method: "POST", body: { action, ...extra } }), () => { void refresh(); setReplanning(false); setNote(""); setConfirmCancel(false); });
  const work = tasks.filter((t) => t.kind === "work");
  const byId = new Map(work.map((t, i) => [t.id, i + 1]));
  const tokens = tasks.reduce((a, t) => a + (t.inputTokens ?? 0) + (t.outputTokens ?? 0), 0);
  const cost = tasks.reduce((a, t) => a + (t.costUsd ? Number(t.costUsd) : 0), 0);
  const delivFor = (taskId: string) => deliverables.find((d) => d.taskId === taskId);
  const review = tasks.filter((t) => t.kind === "review").at(-1);
  const plan = tasks.filter((t) => t.kind === "plan").at(-1);
  const finished = ["done", "cancelled", "failed"].includes(goal.status);
  // Answered directly: a done founder request whose plan turn produced the result, with no team tasks.
  const answered = goal.status === "done" && work.length === 0 && !review && !!plan && plan.status === "done" && !!delivFor(plan.id);
  const result = review && delivFor(review.id) ? delivFor(review.id) : answered ? delivFor(plan!.id) : undefined;
  const planStopped = !!plan && ["failed", "needs_review", "blocked", "cancelled"].includes(plan.status);
  const people = [...new Set(work.map((t) => t.assigneeId))];

  return (
    <>
      <div className="mb-2 text-xs text-muted"><Link href="/work" className="hover:text-fg">Work</Link> / goal</div>
      <PageHeader title={goal.title}
        subtitle={<span className="flex flex-wrap items-center gap-2"><Badge tone={statusTone(goal.status)}>{humanStatus(goal.status)}</Badge><span>coordinated by {nameOf(goal.coordinatorId)}</span><span>· {fmtTime(goal.createdAt)}</span>{data.proposal && <span>· from a proposal by {nameOf(data.proposal.authorId)}</span>}</span>}
        actions={!finished && (
          <>
            {goal.status === "awaiting_approval" && <Button variant="primary" disabled={busy !== null} onClick={() => act("approve")}>{busy === "approve" ? "Starting…" : "Approve plan"}</Button>}
            {["awaiting_approval", "active", "paused"].includes(goal.status) && <Button disabled={busy !== null} onClick={() => setReplanning(!replanning)}>Ask for a new plan</Button>}
            {goal.status === "active" && <Button variant="ghost" disabled={busy !== null} onClick={() => act("pause")}>Pause</Button>}
            {goal.status === "paused" && <Button disabled={busy !== null} onClick={() => act("resume")}>Resume</Button>}
            {confirmCancel
              ? <Button variant="danger" disabled={busy !== null} onClick={() => act("cancel")}>Confirm cancel</Button>
              : <Button variant="ghost" onClick={() => setConfirmCancel(true)}>Cancel goal…</Button>}
          </>
        )} />
      <ErrorNote error={actError} />
      {replanning && (
        <form className="mb-6 grid gap-2 rounded-2xl border border-line bg-surface p-4" onSubmit={(e) => { e.preventDefault(); if (note.trim().length >= 3) void act("replan", { note: note.trim() }); }}>
          <label className="text-sm font-medium" htmlFor="replan-note">What should change?</label>
          <Textarea id="replan-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Skip paid tools, and have Sales talk to the last five churned trials first." maxLength={2000} />
          <div className="flex gap-2"><Button variant="primary" type="submit" disabled={note.trim().length < 3 || busy !== null}>Send to {nameOf(goal.coordinatorId)}</Button><Button variant="ghost" type="button" onClick={() => setReplanning(false)}>Never mind</Button></div>
        </form>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="grid min-w-0 content-start gap-6">
          {goal.status === "needs_input" && (
            <div className="rounded-2xl border border-fg bg-surface p-4 text-sm">
              <div className="font-medium">The team went as far as it could. {work.filter((t) => t.status === "blocked" || t.status === "needs_review").length} tasks need something from you.</div>
              <p className="mt-1 text-muted">Open a blocked task to give the missing information and run it again, or accept it as is. The goal closes when nothing is left waiting.</p>
            </div>
          )}
          {(goal.status === "done" || goal.status === "needs_input") && result && (
            <Section title={answered ? `${nameOf(goal.coordinatorId)}'s answer` : "Result"}>
              <div className="max-h-[70vh] overflow-y-auto scroll-thin"><Markdown text={result.contentMd} /></div>
              {answered && <p className="mt-3 text-xs text-faint">{nameOf(goal.coordinatorId)} did this directly, without team tasks. It is also in your chat with {nameOf(goal.coordinatorId)}, to follow up there.</p>}
            </Section>
          )}
          {goal.status === "awaiting_approval" && (
            <div className="rounded-2xl border border-fg bg-surface p-4 text-sm">
              <div className="font-medium">{nameOf(goal.coordinatorId)} proposes {work.length} tasks.</div>
              <p className="mt-1 text-muted">Nothing runs until you approve. Open a task to read its brief; ask for a new plan if something is off.</p>
              {plan && delivFor(plan.id) && <div className="mt-3 border-t border-line pt-3"><Markdown text={delivFor(plan.id)!.contentMd} /></div>}
            </div>
          )}
          {goal.status === "planning" && (planStopped
            ? (
              <div className="rounded-2xl border border-fg bg-surface p-4 text-sm">
                <div className="font-medium">{nameOf(goal.coordinatorId)} could not answer this request.</div>
                {plan?.blockedReason && <p className="mt-1 text-muted">{plan.blockedReason}</p>}
                <div className="mt-3"><Button size="sm" variant="primary" disabled={busy !== null} onClick={() => run("retry-plan", () => apiFetch(`/api/tasks/${plan!.id}/actions`, { method: "POST", body: { action: "retry" } }), () => void refresh())}>{busy === "retry-plan" ? "Sending…" : "Try again"}</Button></div>
              </div>
            )
            : <div className="rounded-2xl border border-line bg-surface p-4 text-sm text-muted">{nameOf(goal.coordinatorId)} is on it: answering directly or writing a plan for the team. This usually takes under a minute.</div>)}
          {!answered && (
            <section>
              <h2 className="mb-3 text-sm font-semibold">Tasks</h2>
              {work.length === 0 && goal.status !== "planning" && <Empty>No tasks yet.</Empty>}
              <ul className="grid gap-2">
                {work.map((t, i) => <TaskCard key={t.id} t={t} index={i + 1} byId={byId} nameOf={nameOf} deliverable={delivFor(t.id)} onChanged={() => void refresh()} />)}
              </ul>
            </section>
          )}
          {tasks.some((t) => t.kind !== "work") && (
            <section>
              <h2 className="mb-3 text-sm font-semibold">Coordination</h2>
              <ul className="grid gap-2">
                {tasks.filter((t) => t.kind !== "work").map((t) => <TaskCard key={t.id} t={t} index={0} byId={byId} nameOf={nameOf} deliverable={delivFor(t.id)} onChanged={() => void refresh()} />)}
              </ul>
            </section>
          )}
        </div>
        <aside className="grid content-start gap-4">
          <Section title="Brief"><p className="text-sm whitespace-pre-wrap text-muted">{goal.detail}</p></Section>
          <Section title="Numbers">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-xs text-faint">Tasks done</dt><dd className="text-lg font-semibold tabular-nums">{work.filter((t) => t.status === "done").length}/{work.length}</dd></div>
              <div><dt className="text-xs text-faint">People</dt><dd className="text-lg font-semibold tabular-nums">{people.length}</dd></div>
              <div><dt className="text-xs text-faint">Tokens</dt><dd className="text-lg font-semibold tabular-nums">{fmtTokens(tokens)}</dd></div>
              <div><dt className="text-xs text-faint">Cost estimate</dt><dd className="text-lg font-semibold tabular-nums">{cost ? `$${cost.toFixed(2)}` : "—"}</dd></div>
            </dl>
            <p className="mt-2 text-[11px] text-faint">Tokens from the runtime&apos;s per-message usage. Cost is OpenClaw&apos;s list-price estimate, not your bill.</p>
          </Section>
          <Section title="Timeline">
            <ol className="grid gap-2 text-xs">
              {[...data.events.map((e) => ({ at: e.at, text: e.message })), ...data.decisions.map((d) => ({ at: d.createdAt, text: `${d.actor === "founder" ? "You" : d.actor.startsWith("employee:") ? nameOf(d.actor.slice(9)) : d.actor}: ${humanStatus(d.decision)}${d.note ? ` — ${d.note}` : ""}` }))]
                .sort((a, b) => a.at.localeCompare(b.at)).slice(-40).map((x, i) => (
                  <li key={i} className="grid grid-cols-[52px_1fr] gap-2"><span className="text-faint tabular-nums">{new Date(x.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</span><span className="text-muted">{x.text}</span></li>
                ))}
            </ol>
          </Section>
          {finished && <Button variant="ghost" onClick={() => router.push("/")}>Give the company another goal</Button>}
        </aside>
      </div>
    </>
  );
}
