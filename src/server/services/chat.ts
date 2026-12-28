import { runtime } from "../runtime/openclaw-adapter";
import { AppError, errors } from "../../domain/errors";
import type { ChatMessage } from "../../domain/types";
import { mapHistory, type RawMessage } from "../runtime/normalize";
import { employeeByAgentId, getEmployeeRow } from "./employees";
import { requestRewrite } from "./writer";
import { findReceipt, saveReceipt } from "./operations";

type History = { messages?: RawMessage[]; sessionInfo?: { hasActiveRun?: boolean; activeRunIds?: string[] } };

function sessionOf(employeeId: string) {
  const r = getEmployeeRow(employeeId);
  if (r.status === "archived") throw errors.conflict("Employee is archived");
  return { agentId: r.runtimeAgentId, sessionKey: r.mainSessionKey ?? `agent:${r.runtimeAgentId}:main` };
}

export async function getConversation(employeeId: string): Promise<{ messages: ChatMessage[]; active: boolean; activeRunIds: string[] }> {
  const { agentId, sessionKey } = sessionOf(employeeId);
  const h = await runtime().call<History>("chat.history", { sessionKey, agentId, limit: 200, maxChars: 100_000 });
  return {
    messages: withPlainVersions(mapHistory(h.messages ?? []), getEmployeeRow(employeeId)),
    active: Boolean(h.sessionInfo?.hasActiveRun),
    activeRunIds: h.sessionInfo?.activeRunIds ?? [],
  };
}

/** How many of the latest colleague messages the writer rewrites (older ones only if already done). */
const REWRITE_RECENT = 6;

/** Messages teammates sent each other read as the writer's few plain lines; the original stays available. */
function withPlainVersions(messages: ChatMessage[], me: ReturnType<typeof getEmployeeRow>): ChatMessage[] {
  const who = (agentId?: string) => {
    const r = agentId ? employeeByAgentId(agentId) : undefined;
    return r ? `${r.name} (${r.title})` : "a colleague";
  };
  const colleague = messages.filter((m) => m.role === "other" && !m.notice);
  const recent = new Set(colleague.slice(-REWRITE_RECENT).map((m) => m.id));
  return messages.map((m) => {
    if (m.role !== "other" || m.notice) return m;
    const plain = requestRewrite("colleague", m.text, `from ${who(m.fromAgent)} to ${me.name} (${me.title})`, { queue: recent.has(m.id) });
    if (plain === "pending") return { ...m, rewriting: true };
    return plain ? { ...m, plain } : m;
  });
}

/** Accepted ≠ processed: returns the runtime runId; the client polls the conversation. */
export async function sendMessage(employeeId: string, text: string, requestId: string): Promise<{ runId: string; status: string; replayed: boolean }> {
  const prior = findReceipt(requestId);
  if (prior?.runtimeRunId) return { runId: prior.runtimeRunId, status: "accepted", replayed: true };
  const r = getEmployeeRow(employeeId);
  if (r.status !== "ready") throw errors.conflict("Employee is not ready");
  const { agentId, sessionKey } = sessionOf(employeeId);
  // requestId doubles as the Gateway idempotency key: a retried POST cannot start a second run.
  const params = { sessionKey, agentId, message: text, idempotencyKey: requestId };
  let res: { runId?: string; status?: string } = {};
  for (let attempt = 0; ; attempt++) {
    try {
      res = await runtime().call<{ runId?: string; status?: string }>("chat.send", params, 30_000);
      break;
    } catch (e) {
      // The Gateway asks to "retry the same request" while a concurrent duplicate is being
      // admitted. Same idempotency key ⇒ retrying cannot start a second run.
      if (e instanceof AppError && e.code === "RUNTIME_UNAVAILABLE" && /retry the same request/i.test(e.message) && attempt < 4) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      throw e;
    }
  }
  if (!res.runId) throw errors.runtimeOffline("Gateway did not accept the message");
  saveReceipt(requestId, "chat.send", employeeId, res.runId);
  return { runId: res.runId, status: res.status ?? "started", replayed: false };
}

export async function abortRun(employeeId: string, runId?: string) {
  const { agentId, sessionKey } = sessionOf(employeeId);
  return runtime().call<{ ok?: boolean; aborted?: boolean }>("chat.abort", { sessionKey, agentId, ...(runId ? { runId } : {}) });
}
