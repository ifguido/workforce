"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, ApiError, usePoll } from "./client-api";
import { Avatar, ErrorNote, cx, humanStatus } from "./ui";
import { Logo } from "./shell/brand";
import { IconArrowUp, IconChevron } from "./shell/icons";
import type { Inbox, NavState } from "@/server/services/nav";

type Target = { kind: "goal" } | { kind: "chat"; id: string } | { kind: "announce"; department?: string };

const GOAL_IDEAS = [
  "Plan our next 30 days",
  "Find out why trial users don't convert",
  "Audit what we measure and what we can't see yet",
  "Prepare the launch of our next feature",
  "Write this week's company update",
];
const CHAT_IDEAS = ["What are you working on?", "What do you need from me?", "Brief me on your area in five bullets"];

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Working late." : h < 12 ? "Good morning." : h < 19 ? "Good afternoon." : "Good evening.";
}

function encode(t: Target) { return t.kind === "goal" ? "goal" : t.kind === "chat" ? `chat:${t.id}` : `announce:${t.department ?? ""}`; }
function decode(v: string): Target {
  if (v === "goal") return { kind: "goal" };
  if (v.startsWith("chat:")) return { kind: "chat", id: v.slice(5) };
  const d = v.slice(9);
  return { kind: "announce", department: d || undefined };
}

/** First line becomes the goal title (max 160, cut at a word); the whole text is the brief. */
function goalFrom(text: string) {
  const first = text.trim().split("\n")[0]!.trim();
  const title = first.length <= 160 ? first : `${first.slice(0, 157).replace(/\s+\S*$/, "")}…`;
  return { title: title.length >= 3 ? title : text.trim().slice(0, 160), detail: text.trim() };
}

export function Home() {
  const router = useRouter();
  const nav = usePoll<NavState>("/api/nav", 10000);
  const inbox = usePoll<Inbox>("/api/inbox", 8000);
  const [chosen, setTarget] = useState<Target>({ kind: "goal" });
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  const employees = useMemo(() => nav.data?.employees ?? [], [nav.data]);
  const coordinator = employees.find((e) => e.id === nav.data?.coordinatorId);
  // Without a coordinator there is nobody to plan goals: default to talking to the first employee.
  const target: Target = chosen.kind === "goal" && nav.data && !coordinator && employees[0] ? { kind: "chat", id: employees[0].id } : chosen;
  const departments = useMemo(() => [...new Map(employees.filter((e) => e.department).map((e) => [e.department!, e.departmentName ?? e.department!])).entries()], [employees]);
  const chatWith = target.kind === "chat" ? employees.find((e) => e.id === target.id) : undefined;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 320)}px`;
  }, [text]);

  const placeholder = target.kind === "goal" ? `What do you need?${coordinator ? ` ${coordinator.name} does small things right away (a list, notes, an answer) and plans bigger work with the team.` : ""}`
    : target.kind === "chat" ? `Message ${chatWith?.name ?? ""}…`
    : `Tell ${target.department ? departments.find(([k]) => k === target.department)?.[1] ?? "the team" : "everyone"} something…`;

  async function submit() {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true); setError(null); setNote(null);
    try {
      if (target.kind === "goal") {
        const r = await apiFetch<{ goal: { id: string } }>("/api/goals", { method: "POST", body: goalFrom(t) });
        router.push(`/work/${r.goal.id}`);
      } else if (target.kind === "chat") {
        await apiFetch(`/api/chat/${target.id}`, { method: "POST", body: { text: t, requestId: crypto.randomUUID() } });
        router.push(`/employees/${target.id}`);
      } else {
        const r = await apiFetch<{ results: Array<{ name: string; ok: boolean }> }>("/api/announce", { method: "POST", body: { text: t, department: target.department } });
        const ok = r.results.filter((x) => x.ok).length;
        setNote(`Delivered to ${ok} of ${r.results.length}. It is in their conversation for the next time they work, and costs no tokens.`);
        setText("");
      }
    } catch (e) {
      setError(e as ApiError);
    } finally {
      setBusy(false);
    }
  }

  const ideas = target.kind === "goal" ? [...(nav.data?.company.goals ?? []).slice(0, 2).map((g) => `Make progress on: ${g}`), ...GOAL_IDEAS].slice(0, 6) : target.kind === "chat" ? CHAT_IDEAS : [];
  const ib = inbox.data;
  const waiting = (ib?.plans.length ?? 0) + (ib?.proposals.length ?? 0) + (ib?.review.length ?? 0);

  return (
    <div className="flex flex-1 flex-col items-center px-4 pt-[12vh] pb-16">
      <div className="w-full max-w-[780px]">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo size={34} />
          <h1 className="mt-5 text-[28px] font-semibold tracking-tight md:text-[34px]">{greeting()}</h1>
          {nav.data && (
            <p className="mt-1.5 text-sm text-muted">
              {nav.data.company.name || "Your company"} · {employees.length} {employees.length === 1 ? "employee" : "employees"}
              {nav.data.activeGoals ? <> · {nav.data.activeGoals} {nav.data.activeGoals === 1 ? "goal" : "goals"} in progress</> : null}
            </p>
          )}
        </div>

        {nav.data?.coordinator && nav.data.attention.some((a) => a.kind === "input" || a.kind === "review") && (
          <Link href={`/employees/${nav.data.coordinator.id}`}
            className="mb-3 flex items-center gap-3 rounded-2xl border border-warn/60 bg-warn/10 px-4 py-3 text-sm hover:bg-warn/15">
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-warn" />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{nav.data.coordinator.name} is waiting for your answer</span>
              <span className="block truncate text-xs text-muted">{nav.data.attention.filter((a) => a.kind === "input" || a.kind === "review").map((a) => a.title).join(" · ")}</span>
            </span>
            <span className="shrink-0 text-xs font-medium underline underline-offset-4">Reply</span>
          </Link>
        )}
        <form onSubmit={(e) => { e.preventDefault(); void submit(); }}
          className="rounded-[28px] border border-line bg-surface p-2 shadow-[0_8px_40px_-12px_rgba(0,0,0,0.5)] focus-within:border-muted">
          <textarea ref={ref} rows={1} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000}
            aria-label={placeholder} placeholder={placeholder} autoFocus
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } }}
            className="block max-h-80 min-h-[52px] w-full resize-none bg-transparent px-4 pt-3 pb-1 text-[15px] leading-6 placeholder:text-faint focus:outline-none" />
          <div className="flex items-center gap-2 px-2 pb-1">
            <label className="relative inline-flex items-center">
              <span className="sr-only">Send to</span>
              <select value={encode(target)} onChange={(e) => setTarget(decode(e.target.value))}
                className="h-9 appearance-none rounded-full border border-line bg-bg pr-8 pl-3 text-sm font-medium hover:bg-raised focus:outline-none">
                <optgroup label="Company">
                  {coordinator && <option value="goal">Goal · {coordinator.name} plans it</option>}
                  <option value="announce:">Announcement · everyone</option>
                  {departments.map(([k, n]) => <option key={k} value={`announce:${k}`}>Announcement · {n}</option>)}
                </optgroup>
                <optgroup label="Talk to">
                  {employees.map((e) => <option key={e.id} value={`chat:${e.id}`} disabled={e.status !== "ready"}>{e.name} · {e.title}</option>)}
                </optgroup>
              </select>
              <span className="pointer-events-none absolute right-2.5 text-muted"><IconChevron size={14} /></span>
            </label>
            <span className="hidden text-xs text-faint sm:inline">
              {target.kind === "goal" ? "A plan comes back for your approval" : target.kind === "announce" ? "No reply, no tokens" : "Opens the conversation"}
            </span>
            <button type="submit" disabled={!text.trim() || busy} aria-label="Send"
              className="ml-auto flex size-9 items-center justify-center rounded-full bg-fg text-bg transition-opacity disabled:opacity-25">
              {busy ? <span className="size-3 animate-pulse rounded-full bg-bg" /> : <IconArrowUp size={18} />}
            </button>
          </div>
        </form>
        <div className="mt-3"><ErrorNote error={error} /></div>
        {note && <p role="status" className="mt-3 text-center text-sm text-muted">{note}</p>}

        {!text && ideas.length > 0 && (
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {ideas.map((i) => (
              <button key={i} onClick={() => { setText(i); ref.current?.focus(); }}
                className="rounded-full border border-line px-3.5 py-1.5 text-sm text-muted transition-colors hover:bg-surface hover:text-fg">{i}</button>
            ))}
          </div>
        )}

        {ib && (waiting > 0 || ib.goals.length > 0) && (
          <div className="mt-14 grid gap-6">
            {waiting > 0 && (
              <section>
                <div className="mb-2 flex items-baseline justify-between">
                  <h2 className="text-sm font-semibold">Needs your decision</h2>
                  <Link href="/work" className="text-xs text-muted hover:text-fg">Open Work</Link>
                </div>
                <ul className="grid gap-2">
                  {ib.plans.map((p) => (
                    <li key={p.id}><Link href={`/work/${p.id}`} className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 hover:border-muted">
                      <span className="rounded-full bg-raised px-2 py-0.5 text-[11px] font-medium">Plan</span>
                      <span className="min-w-0 flex-1 truncate text-sm">{p.title}</span>
                      <span className="text-xs text-muted">{p.total} tasks · {p.coordinator}</span>
                    </Link></li>
                  ))}
                  {ib.proposals.slice(0, 4).map((p) => (
                    <li key={p.id}><Link href={`/work?proposal=${p.id}`} className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 hover:border-muted">
                      <span className="rounded-full bg-raised px-2 py-0.5 text-[11px] font-medium">{humanStatus(p.kind)}</span>
                      <span className="min-w-0 flex-1 truncate text-sm">{p.title}</span>
                      <span className="text-xs text-muted">from {p.author}</span>
                    </Link></li>
                  ))}
                  {ib.review.slice(0, 3).map((t) => (
                    <li key={t.id}><Link href={`/work/${t.goalId}#task-${t.id}`} className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 hover:border-muted">
                      <span className="rounded-full bg-raised px-2 py-0.5 text-[11px] font-medium text-err">{humanStatus(t.status)}</span>
                      <span className="min-w-0 flex-1 truncate text-sm">{t.title}</span>
                      <span className="text-xs text-muted">{t.assignee}</span>
                    </Link></li>
                  ))}
                </ul>
              </section>
            )}
            {ib.goals.length > 0 && (
              <section>
                <h2 className="mb-2 text-sm font-semibold">In progress</h2>
                <ul className="grid gap-2">
                  {ib.goals.slice(0, 5).map((g) => (
                    <li key={g.id}><Link href={`/work/${g.id}`} className="grid gap-2 rounded-2xl border border-line bg-surface px-4 py-3 hover:border-muted">
                      <span className="flex items-center gap-3">
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">{g.title}</span>
                        <span className="text-xs text-muted">{humanStatus(g.status)}{g.running ? ` · ${g.running} working` : ""}</span>
                      </span>
                      {g.total > 0 && <span className="h-1 overflow-hidden rounded-full bg-raised"><span className="block h-full rounded-full bg-fg" style={{ width: `${Math.round((g.done / g.total) * 100)}%` }} /></span>}
                    </Link></li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}

        {nav.data && employees.length > 0 && !ib?.goals.length && waiting === 0 && (
          <div className="mt-14 flex flex-wrap justify-center gap-3">
            {employees.slice(0, 8).map((e) => (
              <Link key={e.id} href={`/employees/${e.id}`} className={cx("flex items-center gap-2 rounded-full border border-line py-1 pr-3 pl-1 text-sm hover:bg-surface")}>
                <Avatar name={e.name} size={26} /><span>{e.name}</span><span className="text-xs text-faint">{e.title}</span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
