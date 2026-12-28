"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { apiFetch, ApiError, usePoll, uuid } from "./client-api";
import { Avatar, Badge, Button, ErrorNote, cx, fmtTime, statusTone } from "./ui";
import { Markdown } from "./markdown";
import { IconArrowUp, IconStop } from "./shell/icons";
import type { ChatMessage, Employee, ToolActivity } from "@/domain/types";
import type { NavState } from "@/server/services/nav";

type Conversation = { messages: ChatMessage[]; active: boolean; activeRunIds: string[] };
type Pending = { requestId: string; text: string; state: "sending" | "queued" | "failed"; runId?: string; error?: ApiError; sentAt: number };

const SUGGESTIONS = ["What are you working on?", "What do you need from me to do your job better?", "Brief me on your area in five bullets", "What should we measure that we can't see today?"];

function ToolLine({ t, nameOf }: { t: ToolActivity; nameOf: (agentId: string) => string }) {
  const target = typeof t.arguments?.agentId === "string" ? t.arguments.agentId : undefined;
  const command = t.name === "exec" && typeof t.arguments?.command === "string" ? t.arguments.command : undefined;
  const label = t.name === "sessions_send" && target ? `Asked ${nameOf(target)}` : command ? (typeof t.arguments?.title === "string" && t.arguments.title.trim() ? t.arguments.title.trim() : "Ran a command") : `Used ${t.name}`;
  return (
    <details className="group rounded-xl border border-line bg-surface px-3 py-2 text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2 select-none">
        <span className="font-medium">{label}</span>
        <Badge tone={t.resultStatus === "ok" ? "ok" : statusTone(t.resultStatus)}>{t.resultStatus ?? "no result recorded"}</Badge>
        <span className="ml-auto font-mono text-[11px] text-faint">{t.name}</span>
      </summary>
      <div className="mt-2 grid gap-2 text-xs">
        {typeof t.arguments?.message === "string" && <div><div className="text-faint">Request</div><div className="whitespace-pre-wrap">{t.arguments.message}</div></div>}
        {command && <div><div className="text-faint">Command{typeof t.arguments?.workdir === "string" ? ` · in ${t.arguments.workdir}` : ""}</div><pre className="overflow-x-auto whitespace-pre-wrap font-mono [overflow-wrap:anywhere]">{command}</pre></div>}
        {t.resultText && <div><div className="text-faint">{command ? "Output" : t.resultStatus === "ok" ? "Reply" : "Runtime result"}</div><div className={command ? "max-h-72 overflow-auto whitespace-pre-wrap font-mono [overflow-wrap:anywhere]" : "whitespace-pre-wrap"}>{t.resultText}</div></div>}
      </div>
    </details>
  );
}

/** First sentence or so, for messages the writer has not rewritten. */
function preview(text: string, max = 180): string {
  const flat = text.replace(/[#*_`>]/g, "").replace(/\s+/g, " ").trim();
  const cut = flat.slice(0, max);
  const stop = cut.search(/[.!?](\s|$)/);
  return stop > 40 ? cut.slice(0, stop + 1) : flat.length > max ? `${cut}…` : flat;
}

/** A message one teammate sent another: the writer's version first, the original folded. */
function ColleagueMessage({ m, from, to }: { m: ChatMessage; from: string; to: string }) {
  const long = m.text.length > 280;
  return (
    <article className="rounded-2xl border border-line px-4 py-3">
      <header className="mb-1.5 flex items-center gap-2 text-xs text-muted">
        <Avatar name={from} size={18} /><span><span className="font-medium text-fg">{from}</span> → {to}</span>
        <span className="text-faint">{fmtTime(m.createdAt)}</span>
      </header>
      {m.plain ? (
        <div className="grid gap-1.5">
          <p className="font-medium">{m.plain.headline}</p>
          {m.plain.points.length > 0 && <ul className="grid list-disc gap-1 pl-5 text-sm text-muted">{m.plain.points.map((p, i) => <li key={i}>{p}</li>)}</ul>}
          {m.plain.ask && <p className="rounded-xl bg-warn/10 px-3 py-2 text-sm"><span className="font-medium text-warn">Needs you: </span>{m.plain.ask}</p>}
        </div>
      ) : long ? (
        <p className="text-sm text-muted">{preview(m.text)}{m.rewriting && <span className="ml-2 text-xs text-faint">· the writer is summarizing it</span>}</p>
      ) : (
        <Markdown text={m.text} />
      )}
      {(m.plain || long) && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer list-none text-xs text-muted underline underline-offset-4 select-none hover:text-fg">Original message</summary>
          <div className="mt-2 border-l border-line pl-3"><Markdown text={m.text} /></div>
        </details>
      )}
    </article>
  );
}

function Thinking({ name }: { name: string }) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted" role="status">
      <span className="flex gap-1" aria-hidden>
        {[0, 1, 2].map((i) => <span key={i} className="size-1.5 animate-pulse rounded-full bg-muted" style={{ animationDelay: `${i * 160}ms` }} />)}
      </span>
      {name} is working on the Gateway
    </div>
  );
}

/** The element that scrolls the chat: the nearest scrollable ancestor, or the page. */
function scrollBox(el: HTMLElement): HTMLElement {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

export function Chat({ employee, colleagues }: { employee: Employee; colleagues: Employee[] }) {
  const [pending, setPending] = useState<Pending[]>([]);
  const [text, setText] = useState("");
  const [abortErr, setAbortErr] = useState<ApiError | null>(null);
  const fast = pending.some((p) => p.state !== "failed");
  const { data, error, refresh } = usePoll<Conversation>(`/api/chat/${employee.id}`, fast ? 1500 : 4000);
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const active = Boolean(data?.active);
  const nameOf = (agentId: string) => colleagues.find((c) => c.runtimeAgentId === agentId)?.name ?? agentId;
  // "Ask … about it" links open the chat with the start of a message ready to finish.
  useEffect(() => {
    const draft = new URLSearchParams(window.location.search).get("draft");
    if (!draft) return;
    setText((t) => t || draft.slice(0, 2000));
    window.history.replaceState(null, "", window.location.pathname);
    requestAnimationFrame(() => { const el = input.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
  }, []);
  // In the coordinator's chat, what is waiting for the founder stays in view above the composer.
  const nav = usePoll<NavState>("/api/nav", 8000);
  const waiting = nav.data?.coordinator?.id === employee.id ? nav.data.attention : [];

  // A pending message is reconciled once the runtime transcript contains it.
  useEffect(() => {
    if (!data) return;
    setPending((ps) => ps.filter((p) => p.state === "failed" || p.state === "sending" || !data.messages.some((m) => m.role === "user" && m.text.includes(p.text.trim()) && (!m.createdAt || Date.parse(m.createdAt) >= p.sentAt - 120_000))));
  }, [data]);
  // Follow the conversation while the founder is at the end of it (or just sent something); leave
  // them where they are while they read older messages. Scroll to the very end: the composer is
  // sticky, so aligning the last message with the bottom edge would put it behind the composer.
  const stick = useRef(true);
  const loaded = Boolean(data);
  useEffect(() => {
    if (!bottom.current) return;
    const box = scrollBox(bottom.current);
    const target: HTMLElement | Window = box === document.scrollingElement ? window : box;
    const onScroll = () => { stick.current = box.scrollHeight - box.scrollTop - box.clientHeight < 160; };
    target.addEventListener("scroll", onScroll, { passive: true });
    return () => target.removeEventListener("scroll", onScroll);
  }, [loaded]);
  const lastLength = data?.messages.at(-1)?.text.length ?? 0;
  useEffect(() => {
    if (!stick.current || !bottom.current) return;
    const box = scrollBox(bottom.current);
    requestAnimationFrame(() => box.scrollTo({ top: box.scrollHeight }));
  }, [data?.messages.length, lastLength, pending.length, active]);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  async function deliver(p: Pending) {
    setPending((ps) => [...ps.filter((x) => x.requestId !== p.requestId), { ...p, state: "sending", error: undefined }]);
    try {
      const res = await apiFetch<{ runId: string }>(`/api/chat/${employee.id}`, { method: "POST", body: { text: p.text, requestId: p.requestId } });
      setPending((ps) => ps.map((x) => (x.requestId === p.requestId ? { ...x, state: "queued", runId: res.runId } : x)));
      void refresh();
    } catch (e) {
      setPending((ps) => ps.map((x) => (x.requestId === p.requestId ? { ...x, state: "failed", error: e as ApiError } : x)));
    }
  }
  const send = (t: string) => {
    const v = t.trim();
    if (!v) return;
    stick.current = true; // what you just sent is always in view
    setText("");
    void deliver({ requestId: uuid(), text: v, state: "sending", sentAt: Date.now() });
  };

  const disabled = employee.status !== "ready";
  const empty = data?.messages.length === 0 && pending.length === 0;
  return (
    <div className="flex flex-1 flex-col">
      <div className="mx-auto w-full max-w-[780px] flex-1 px-4 pb-6">
        <ErrorNote error={error} />
        {empty && (
          <div className="flex flex-col items-center pt-[10vh] text-center">
            <Avatar name={employee.name} size={56} />
            <h2 className="mt-4 text-2xl font-semibold tracking-tight">Ask {employee.name} anything</h2>
            <p className="mt-1 max-w-md text-sm text-muted">{employee.title}. Remembers your conversations and can ask the colleagues you allowed.</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => <button key={s} disabled={disabled} onClick={() => send(s)} className="rounded-full border border-line px-3.5 py-1.5 text-sm text-muted hover:bg-surface hover:text-fg disabled:opacity-40">{s}</button>)}
            </div>
          </div>
        )}
        <div className="grid gap-6 pt-4" aria-live="polite">
          {data?.messages.map((m, i) => (
            m.role === "user" ? (
              <article key={m.id} className="flex flex-col items-end">
                <div className="max-w-[85%] rounded-3xl rounded-br-lg bg-raised px-4 py-2.5 whitespace-pre-wrap">{m.text}</div>
                <span className="mt-1 text-[11px] text-faint">{fmtTime(m.createdAt)}</span>
              </article>
            ) : m.role === "other" && m.failed ? (
              <div key={m.id} className="flex flex-col items-center gap-2 text-center text-sm" role="alert">
                <span className="flex items-center gap-1.5 text-warn"><span aria-hidden className="size-1.5 rounded-full bg-warn" />{employee.name} could not answer</span>
                <span className="max-w-md text-xs text-muted">{m.text}</span>
                {(() => {
                  const prev = data.messages.slice(0, i).reverse().find((x) => x.role === "user");
                  const answered = data.messages.slice(i + 1).some((x) => x.role === "assistant");
                  return prev && !answered ? <Button size="sm" variant="ghost" disabled={disabled || active} onClick={() => send(prev.text)}>Send again</Button> : null;
                })()}
              </div>
            ) : m.role === "other" && m.notice ? (
              <div key={m.id} className="flex items-center gap-3 text-xs text-muted" role="note">
                <span className="h-px flex-1 bg-line" />
                <span className="flex max-w-[80%] items-center gap-1.5"><span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warn" />Workforce: {m.text}</span>
                <span className="h-px flex-1 bg-line" />
              </div>
            ) : m.role === "other" ? (
              <ColleagueMessage key={m.id} m={m} from={nameOf(m.fromAgent ?? "another agent")} to={employee.name} />
            ) : (
              <article key={m.id} className="group">
                <header className="mb-1.5 flex items-center gap-2 text-xs text-muted">
                  <Avatar name={employee.name} size={20} /><span className="font-medium text-fg">{employee.name}</span>
                  <span className="text-faint">{fmtTime(m.createdAt)}</span>
                  {m.runId && <span className="font-mono text-faint opacity-0 transition-opacity group-hover:opacity-100" title="OpenClaw run id">{m.runId.slice(0, 8)}</span>}
                </header>
                {m.text && <Markdown text={m.text} />}
                {m.tools && m.tools.length > 0 && <div className="mt-2 grid gap-1.5">{m.tools.map((t, i) => <ToolLine key={i} t={t} nameOf={nameOf} />)}</div>}
              </article>
            )
          ))}
          {pending.map((p) => (
            <article key={p.requestId} className="flex flex-col items-end">
              <div className={cx("max-w-[85%] rounded-3xl rounded-br-lg bg-raised px-4 py-2.5 whitespace-pre-wrap", p.state !== "failed" && "opacity-70")}>{p.text}</div>
              <span className="mt-1 text-[11px] text-faint">{p.state === "queued" ? "accepted by the Gateway" : p.state === "sending" ? "sending…" : ""}</span>
              {p.state === "failed" && (
                <div className="mt-2 flex flex-wrap items-start justify-end gap-2">
                  <ErrorNote error={p.error} />
                  <Button size="sm" onClick={() => deliver(p)}>Retry</Button>
                  <Button size="sm" variant="ghost" onClick={() => setPending((ps) => ps.filter((x) => x.requestId !== p.requestId))}>Discard</Button>
                </div>
              )}
            </article>
          ))}
          {active && <Thinking name={employee.name} />}
          <ErrorNote error={abortErr} />
          <div ref={bottom} />
        </div>
      </div>
      <div className="sticky bottom-0 bg-gradient-to-t from-bg via-bg to-transparent px-4 pt-6 pb-4">
        {waiting.length > 0 && (
          // Opaque and folded by default: it must never cover the conversation.
          <details className="group mx-auto mb-2 w-full max-w-[780px] rounded-2xl border border-warn/60 bg-bg">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-2xl bg-warn/10 px-4 py-2 text-sm select-none">
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warn" />
              <span className="shrink-0 font-semibold text-warn">Waiting for you · {waiting.length}</span>
              <span className="min-w-0 truncate text-muted">{waiting[0].title}{waiting.length > 1 ? ` and ${waiting.length - 1} more` : ""}</span>
              <span className="ml-auto shrink-0 text-xs text-muted group-open:hidden">Show</span>
              <span className="ml-auto hidden shrink-0 text-xs text-muted group-open:inline">Hide</span>
            </summary>
            <div className="scroll-thin max-h-48 overflow-y-auto px-4 pt-1 pb-2.5">
              <ul className="grid gap-1.5">
                {waiting.map((a) => (
                  <li key={`${a.kind}-${a.id}`} className="flex min-w-0 items-baseline gap-2 text-sm">
                    <span className="min-w-0"><span className="font-medium">{a.title}</span> <span className="text-muted">· {a.why}</span></span>
                    <Link href={a.href} className="ml-auto shrink-0 text-xs text-muted underline underline-offset-4 hover:text-fg">{a.kind === "plan" || a.kind === "proposal" ? "Decide" : "Details"}</Link>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-xs text-muted">Answer here in your own words, for example &quot;ya funciona, seguí&quot;. {employee.name} restarts the work and tells you what happened.</p>
            </div>
          </details>
        )}
        <form className="mx-auto flex w-full max-w-[780px] items-end gap-2 rounded-[28px] border border-line bg-surface p-2 focus-within:border-muted"
          onSubmit={(e) => { e.preventDefault(); send(text); }}>
          <textarea ref={input} aria-label={`Message ${employee.name}`} value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={16000}
            placeholder={disabled ? `${employee.name} is not ready` : `Message ${employee.name}…`} disabled={disabled}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }}
            className="max-h-60 min-h-[40px] flex-1 resize-none bg-transparent px-3 py-2 text-[15px] leading-6 placeholder:text-faint focus:outline-none" />
          {active ? (
            <button type="button" aria-label="Stop" title="Stop the run" className="flex size-10 items-center justify-center rounded-full border border-line hover:bg-raised"
              onClick={async () => {
                setAbortErr(null);
                try { await apiFetch(`/api/chat/${employee.id}/abort`, { method: "POST", body: { runId: data?.activeRunIds[0] } }); void refresh(); }
                catch (e) { setAbortErr(e as ApiError); }
              }}><IconStop size={16} /></button>
          ) : (
            <button type="submit" aria-label="Send" disabled={disabled || !text.trim()} className="flex size-10 items-center justify-center rounded-full bg-fg text-bg disabled:opacity-25"><IconArrowUp size={18} /></button>
          )}
        </form>
        <p className="mx-auto mt-2 max-w-[780px] text-center text-[11px] text-faint">Runs on your OpenClaw Gateway. Employees can make mistakes; they cannot send email, post or pay.</p>
      </div>
    </div>
  );
}
