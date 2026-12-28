// Map real OpenClaw 2026.12.21 payload shapes (observed in evidence/raw) to Workforce
// domain types. Never invent: unknown/missing fields stay undefined or "unknown".
import type { ChatMessage, Delegation, Job, Run, RunStatus, Schedule, ToolActivity } from "../../domain/types";

type Block = { type?: string; text?: string; name?: string; arguments?: Record<string, unknown>; content?: unknown; id?: string };
export type RawMessage = {
  role?: string;
  content?: string | Block[];
  timestamp?: number;
  runId?: string;
  customType?: string;
  model?: string;
  openclawRunError?: { summary?: string };
  toolName?: string;
  isError?: boolean;
  provenance?: { kind?: string; sourceSessionKey?: string; sourceTool?: string };
  senderSession?: { sessionKey?: string; agentId?: string };
  idempotencyKey?: string;
  __openclaw?: { id?: string; seq?: number; runId?: string };
};

/** Run linkage as recorded by the runtime: __openclaw.runId, or "<runId>:user" idempotency keys. */
export function runIdOf(m: RawMessage): string | undefined {
  if (m.runId) return m.runId;
  if (m.__openclaw?.runId) return m.__openclaw.runId;
  const k = m.idempotencyKey;
  return k && k.endsWith(":user") ? k.slice(0, -5) : undefined;
}

/** Prefix of messages Workforce sends into the coordinator's chat (kept in sync with the engine). */
export const WORKFORCE_UPDATE = "[Workforce update]";

/** chat.inject labels Workforce uses ("[Workforce]", "[Workforce note]"): shown as one line. */
const INJECTED = /^\[Workforce(?: note)?\]\s*/;
/** The AI provider is resting (usage limit, rate limit, short break): nobody needs to act; try again later. */
export const PROVIDER_PAUSE = /usage limit|short break|rate.?limit|overloaded|cooldown|try again/i;

/** One readable line from a multi-line note: bullets joined, whitespace collapsed. */
export function oneLine(text: string, max = 220): string {
  const s = text.split("\n").map((l) => l.trim().replace(/^[-*•]\s+/, "")).filter(Boolean).join(" · ").replace(/:\s·\s/g, ": ").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** What the founder should read when a run failed before replying. */
export function failureText(summary: string, what: "message" | "task" = "message"): string {
  const stopped = what === "task" ? "this task stopped" : "this message was not answered";
  const again = what === "task" ? "Tell the Chief of Staff to continue" : "Send it again";
  if (/usage limit/i.test(summary)) return `The AI subscription reached its usage limit, so ${stopped}. ${again} when the limit resets.`;
  if (/short break|rate.?limit|overloaded/i.test(summary)) return `The AI service is busy, so ${stopped}. ${again} in a few minutes.`;
  return `${stopped[0].toUpperCase()}${stopped.slice(1)}: ${oneLine(summary.replace(/[⚠️]+/gu, "").replace(/^\W+/, ""), 200)}`;
}

const iso = (ms?: number) => (typeof ms === "number" && ms > 0 ? new Date(ms).toISOString() : undefined);

export function blockText(content: RawMessage["content"]): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  // Internal reasoning ("thinking") is never shown (MASTER_PLAN §2.5).
  return content.filter((b) => b.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n").trim();
}

function parseStatus(text: string): { status?: string; reply?: string; runId?: string; sessionKey?: string; error?: string } {
  try {
    const j = JSON.parse(text) as Record<string, unknown>;
    return {
      status: typeof j.status === "string" ? j.status : undefined,
      reply: typeof j.reply === "string" ? j.reply : undefined,
      runId: typeof j.runId === "string" ? j.runId : undefined,
      sessionKey: typeof j.sessionKey === "string" ? j.sessionKey : undefined,
      error: typeof j.error === "string" ? j.error : undefined,
    };
  } catch {
    return {};
  }
}

// Never list "exec" here: with Code Mode off it would be a real shell tool and must stay visible.
const META_TOOLS = new Set(["dispatch_action", "tool_describe", "tool_search"]);

/** Collapse a transcript into display rows. Tool calls become verifiable activity on the turn. */
export function mapHistory(messages: RawMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  let lastAssistant: ChatMessage | null = null;
  messages.forEach((m, i) => {
    const id = `${m.__openclaw?.id ?? "row"}:${m.__openclaw?.seq ?? i}:${i}`;
    if (m.provenance?.kind === "inter_session") {
      out.push({ id, role: "other", text: blockText(m.content), createdAt: iso(m.timestamp), fromAgent: m.senderSession?.agentId ?? undefined });
      lastAssistant = null;
      return;
    }
    if (m.role === "user" && blockText(m.content).startsWith(WORKFORCE_UPDATE)) {
      // Workforce asked the coordinator to brief the founder: show the headline, not the prompt.
      const head = blockText(m.content).split("\n")[0].slice(WORKFORCE_UPDATE.length).trim();
      out.push({ id, role: "other", notice: true, text: head, createdAt: iso(m.timestamp), runId: runIdOf(m) });
      lastAssistant = null;
      return;
    }
    if (m.role === "custom" && m.customType === "run-failed-before-reply") {
      const summary = m.openclawRunError?.summary ?? blockText(m.content);
      out.push({ id, role: "other", notice: true, failed: true, text: failureText(summary || "the run failed"), createdAt: iso(m.timestamp), runId: runIdOf(m) });
      lastAssistant = null;
      return;
    }
    if (m.role === "assistant" && m.model === "gateway-injected" && INJECTED.test(blockText(m.content))) {
      out.push({ id, role: "other", notice: true, text: oneLine(blockText(m.content).replace(INJECTED, "")), createdAt: iso(m.timestamp) });
      lastAssistant = null;
      return;
    }
    if (m.role === "user") {
      out.push({ id, role: "user", text: blockText(m.content), createdAt: iso(m.timestamp), runId: runIdOf(m) });
      lastAssistant = null;
      return;
    }
    if (m.role === "assistant" && m.model === "gateway-injected") {
      // Workforce put this in the chat for the employee (a direct answer to a request): its own bubble.
      out.push({ id, role: "assistant", text: blockText(m.content), createdAt: iso(m.timestamp), tools: [] });
      lastAssistant = null;
      return;
    }
    if (m.role === "assistant") {
      const text = blockText(m.content);
      // Tool Search / Code Mode wrappers are runtime plumbing; the real action arrives as a
      // nested-tool row (with its result) and is recorded there instead.
      const calls: ToolActivity[] = Array.isArray(m.content)
        ? m.content.filter((b) => b.type === "toolCall" && !META_TOOLS.has(b.name ?? "")).map((b) => ({ name: displayToolName(b), arguments: toolArgs(b) }))
        : [];
      if (!lastAssistant) {
        lastAssistant = { id, role: "assistant", text, createdAt: iso(m.timestamp), runId: runIdOf(m), tools: [] };
        out.push(lastAssistant);
      } else if (text) {
        lastAssistant.text = lastAssistant.text ? `${lastAssistant.text}\n\n${text}` : text;
      }
      // Generic wrappers (exec/dispatch_action) are replaced by their nested call below.
      lastAssistant.tools!.push(...calls);
      return;
    }
    if (m.role === "custom" && m.customType === "openclaw.nested-tool.v1" && Array.isArray(m.content)) {
      const call = m.content.find((b) => b.type === "toolCall");
      const result = m.content.find((b) => b.type === "toolResult");
      if (call && lastAssistant) {
        const parsed = parseStatus(blockText((result?.content as RawMessage["content"]) ?? ""));
        lastAssistant.tools!.push({ name: call.name ?? "tool", arguments: call.arguments, resultStatus: parsed.status, resultText: parsed.reply ?? parsed.error });
      }
      return;
    }
    if (m.role === "toolResult" && lastAssistant && !META_TOOLS.has(m.toolName ?? "")) {
      const raw = blockText(m.content);
      const parsed = parseStatus(raw);
      const pending = [...lastAssistant.tools!].reverse().find((t) => !t.resultStatus);
      if (pending && parsed.status) {
        pending.resultStatus = parsed.status;
        pending.resultText = parsed.reply ?? parsed.error;
      } else if (pending && pending.name === "exec" && raw) {
        // Shell output is plain text, not a status object: show it as the runtime returned it.
        pending.resultStatus = m.isError ? "error" : "returned";
        pending.resultText = raw.length > 4000 ? `${raw.slice(0, 4000)}\n… (${raw.length - 4000} more characters)` : raw;
      }
    }
  });
  return out.filter((m) => m.text || (m.tools && m.tools.length));
}

function displayToolName(b: Block): string {
  if (b.name === "dispatch_action" && typeof b.arguments?.id === "string") return b.arguments.id;
  return b.name ?? "tool";
}
function toolArgs(b: Block): Record<string, unknown> | undefined {
  if (b.name === "dispatch_action" && b.arguments?.args && typeof b.arguments.args === "object") return b.arguments.args as Record<string, unknown>;
  return b.arguments;
}

/** Delegations observed in a transcript: outgoing sessions_send calls with the runtime's result. */
export function extractOutgoingDelegations(fromAgentId: string, messages: RawMessage[]): Delegation[] {
  const found: Delegation[] = [];
  for (const m of messages) {
    if (m.role === "custom" && m.customType === "openclaw.nested-tool.v1" && Array.isArray(m.content)) {
      const call = m.content.find((b) => b.type === "toolCall" && b.name === "sessions_send");
      if (!call) continue;
      const result = m.content.find((b) => b.type === "toolResult");
      const parsed = parseStatus(blockText((result?.content as RawMessage["content"]) ?? ""));
      found.push({
        fromAgentId,
        toAgentId: String(call.arguments?.agentId ?? call.arguments?.sessionKey ?? "unknown"),
        message: String(call.arguments?.message ?? ""),
        status: parsed.status ?? (result ? "unknown" : "pending"),
        reply: parsed.reply ?? parsed.error,
        runId: parsed.runId ?? runIdOf(m),
        targetSessionKey: parsed.sessionKey,
        observedAt: iso(m.timestamp),
      });
    }
  }
  return found;
}

/** Inbound requests on the target side, proving the colleague ran its own turn. */
export function extractInboundRequests(messages: RawMessage[]): Array<{ fromAgentId?: string; text: string; at?: string }> {
  return messages
    .filter((m) => m.provenance?.kind === "inter_session" && m.provenance?.sourceTool === "sessions_send")
    .map((m) => ({ fromAgentId: m.senderSession?.agentId, text: blockText(m.content), at: iso(m.timestamp) }));
}

// ---------- cron ----------
export type RawCronJob = {
  id: string;
  name?: string;
  agentId?: string;
  enabled?: boolean;
  schedule?: { kind?: string; expr?: string; tz?: string; everyMs?: number; at?: string };
  payload?: { kind?: string; message?: string };
  state?: { nextRunAtMs?: number; lastRunAtMs?: number; runningAtMs?: number };
  lastRunStatus?: string;
  lastRunError?: string;
  lastRunAtMs?: number;
  nextRunAtMs?: number;
};

export function mapSchedule(s: RawCronJob["schedule"], fallbackTz?: string): Schedule | null {
  if (!s) return null;
  if (s.kind === "cron" && s.expr) return { kind: "cron", expression: s.expr, timezone: s.tz ?? fallbackTz ?? "UTC" };
  if (s.kind === "every" && typeof s.everyMs === "number") return { kind: "every", intervalMs: s.everyMs };
  if (s.kind === "at" && s.at) return { kind: "at", at: s.at, timezone: fallbackTz ?? "UTC" };
  return null;
}

export function toRuntimeSchedule(s: Schedule): Record<string, unknown> {
  switch (s.kind) {
    case "cron": return { kind: "cron", expr: s.expression, tz: s.timezone };
    case "every": return { kind: "every", everyMs: s.intervalMs };
    case "at": return { kind: "at", at: s.at };
    default: throw new Error("manual schedules are not scheduler jobs");
  }
}

export function mapJob(j: RawCronJob, link?: { employeeId: string; origin: Job["origin"]; timezone?: string | null }): Job | null {
  const schedule = mapSchedule(j.schedule, link?.timezone ?? undefined);
  if (!schedule) return null; // command/script/stream jobs are not Workforce jobs
  const next = j.state?.nextRunAtMs ?? j.nextRunAtMs;
  const last = j.state?.lastRunAtMs ?? j.lastRunAtMs;
  return {
    id: j.id,
    runtimeJobId: j.id,
    employeeId: link?.employeeId,
    runtimeAgentId: j.agentId,
    name: j.name ?? j.id,
    instructions: j.payload?.kind === "agentTurn" ? j.payload.message ?? "" : "",
    schedule,
    enabled: Boolean(j.enabled),
    origin: link?.origin ?? "unknown",
    nextRunAt: iso(next),
    lastRunAt: iso(last),
    lastRunStatus: j.lastRunStatus,
    lastRunError: j.lastRunError,
    managed: Boolean(link),
  };
}

export type RawCronRun = {
  runId?: string; jobId: string; jobName?: string; status?: string; completionStatus?: string; summary?: string;
  error?: string; errorReason?: string; sessionKey?: string; runAtMs?: number; ts?: number; durationMs?: number;
  model?: string; provider?: string; result?: { outcome?: string; summary?: string };
  usage?: { input_tokens?: number; output_tokens?: number; input?: number; output?: number; inputTokens?: number; outputTokens?: number };
  deliveryStatus?: string;
};

export function mapRun(r: RawCronRun, agentFromSession?: string): Run {
  const status: RunStatus = r.status === "ok" ? "completed" : r.status === "error" ? "failed" : r.status === "skipped" ? "skipped" : "unknown";
  const o = r.result?.outcome;
  // Runtime completed ≠ objective met: outcome only from the runtime's own result field.
  const outcome = o === "done" || o === "progress" ? "delivered" : o === "blocked" || o === "needs_attention" ? "blocked" : o === "no_change" ? "no_change" : "unknown";
  return {
    id: r.runId ?? `${r.jobId}:${r.ts}`,
    runtimeRunId: r.runId ?? "",
    jobId: r.jobId,
    jobName: r.jobName,
    runtimeAgentId: agentFromSession,
    sessionKey: r.sessionKey,
    status,
    outcome,
    startedAt: iso(r.runAtMs),
    finishedAt: iso(r.ts),
    durationMs: r.durationMs,
    summary: r.result?.summary ?? r.summary,
    model: r.model ? `${r.provider ? `${r.provider}/` : ""}${r.model}` : undefined,
    error: r.error ? { code: r.errorReason ?? "error", message: r.error, retryable: ["rate_limit", "overloaded", "timeout", "server_error"].includes(r.errorReason ?? "") } : undefined,
    usage: r.usage ? { inputTokens: r.usage.input_tokens ?? r.usage.inputTokens ?? r.usage.input, outputTokens: r.usage.output_tokens ?? r.usage.outputTokens ?? r.usage.output } : undefined,
  };
}

export function agentFromSessionKey(key?: string): string | undefined {
  const m = /^agent:([^:]+):/.exec(key ?? "");
  return m?.[1];
}
