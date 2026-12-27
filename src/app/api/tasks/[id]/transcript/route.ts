import { NextResponse } from "next/server";
import { api } from "@/server/http/handler";
import { getTask } from "@/server/services/ledger";
import { getEmployeeRow } from "@/server/services/employees";
import { runtime } from "@/server/runtime/openclaw-adapter";
import { mapHistory, type RawMessage } from "@/server/runtime/normalize";

export const dynamic = "force-dynamic";
type P = { id: string };
// The runtime's own record of the task session: the evidence behind a deliverable.
export const GET = api<P>(async (_req, { id }) => {
  const t = getTask(id);
  if (!t.sessionKey) return NextResponse.json({ messages: [], sessionKey: null, runId: null });
  const r = getEmployeeRow(t.assigneeId);
  const h = await runtime().call<{ messages?: RawMessage[] }>("chat.history", { sessionKey: t.sessionKey, agentId: r.runtimeAgentId, limit: 100, maxChars: 200_000 });
  return NextResponse.json({ messages: mapHistory(h.messages ?? []), sessionKey: t.sessionKey, runId: t.runId });
});
