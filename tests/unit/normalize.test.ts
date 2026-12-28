import { describe, expect, it } from "vitest";
import fx from "../fixtures/history-delegation.json";
import { mapHistory, extractOutgoingDelegations, extractInboundRequests, mapRun, mapSchedule, toRuntimeSchedule, agentFromSessionKey, type RawMessage } from "@/server/runtime/normalize";

describe("mapHistory", () => {
  const rows = mapHistory(fx.messages as RawMessage[]);
  it("hides internal reasoning and meta tools, keeps one real tool call with its result", () => {
    const a = rows.find((r) => r.role === "assistant")!;
    expect(JSON.stringify(rows)).not.toContain("secret reasoning");
    expect(a.tools).toEqual([{ name: "sessions_send", arguments: { agentId: "oliver", message: "Give one goal" }, resultStatus: "ok", resultText: "Book five demos." }]);
  });
  it("links runs from runtime metadata", () => {
    expect(rows[0]).toMatchObject({ role: "user", runId: "run-1" });
    expect(rows[1].runId).toBe("run-1");
  });
  it("marks inbound inter-session turns with the sender", () => {
    expect(mapHistory(fx.inbound as RawMessage[])[0]).toMatchObject({ role: "other", fromAgent: "alfred", text: "Give one goal" });
  });
});

describe("delegation evidence", () => {
  it("extracts sessions_send calls with the runtime status", () => {
    expect(extractOutgoingDelegations("alfred", fx.messages as RawMessage[])).toEqual([
      expect.objectContaining({ fromAgentId: "alfred", toAgentId: "oliver", status: "ok", reply: "Book five demos.", targetSessionKey: "agent:oliver:main" }),
    ]);
    expect(extractOutgoingDelegations("oliver", fx.forbidden as RawMessage[])[0]).toMatchObject({ status: "forbidden", toAgentId: "alfred" });
  });
  it("finds inbound requests on the target side", () => {
    expect(extractInboundRequests(fx.inbound as RawMessage[])).toEqual([expect.objectContaining({ fromAgentId: "alfred", text: "Give one goal" })]);
  });
});

describe("cron mapping", () => {
  it("round-trips schedules", () => {
    expect(mapSchedule({ kind: "cron", expr: "0 9 * * 1-5", tz: "Europe/Madrid" })).toEqual({ kind: "cron", expression: "0 9 * * 1-5", timezone: "Europe/Madrid" });
    expect(toRuntimeSchedule({ kind: "every", intervalMs: 3_600_000 })).toEqual({ kind: "every", everyMs: 3_600_000 });
  });
  it("never treats runtime completion as objective met", () => {
    const run = mapRun({ jobId: "j", runId: "cron-request.1", status: "ok", summary: "blocked: no data", usage: { input_tokens: 10, output_tokens: 3 } }, "oliver");
    expect(run).toMatchObject({ status: "completed", outcome: "unknown", usage: { inputTokens: 10, outputTokens: 3 } });
    expect(mapRun({ jobId: "j", status: "error", error: "quota", errorReason: "rate_limit" }).error).toMatchObject({ retryable: true });
  });
  it("parses agent from session keys", () => {
    expect(agentFromSessionKey("agent:emma:cron:abc:run:1")).toBe("emma");
  });
});

describe("shell commands on the founder's computer", () => {
  // Shape captured from OpenClaw 2026.12.21 chat.history (exec pinned to a node host).
  const rows = mapHistory([
    { role: "user", content: [{ type: "text", text: "What is on the Desktop?" }], __openclaw: { id: "u", seq: 1 } },
    { role: "assistant", content: [{ type: "toolCall", name: "exec", arguments: { command: "ls ~/Desktop | head -3", title: "List Desktop entries" } }], __openclaw: { id: "a", seq: 2 } },
    { role: "toolResult", toolName: "exec", isError: false, content: [{ type: "text", text: "Node: abc123\nDocs\nPhotos\nProjects\n" }], __openclaw: { id: "r", seq: 3 } },
    { role: "assistant", content: [{ type: "text", text: "Docs, Photos and Projects." }], __openclaw: { id: "b", seq: 4 } },
  ] as RawMessage[]);
  it("keeps the command and its raw output on the turn", () => {
    const a = rows.find((r) => r.role === "assistant")!;
    expect(a.tools).toEqual([{ name: "exec", arguments: { command: "ls ~/Desktop | head -3", title: "List Desktop entries" }, resultStatus: "returned", resultText: "Node: abc123\nDocs\nPhotos\nProjects" }]);
    expect(a.text).toBe("Docs, Photos and Projects.");
  });
  it("marks a failed command as an error", () => {
    const r = mapHistory([
      { role: "assistant", content: [{ type: "toolCall", name: "exec", arguments: { command: "false" } }], __openclaw: { id: "a", seq: 1 } },
      { role: "toolResult", toolName: "exec", isError: true, content: [{ type: "text", text: "exit 1" }], __openclaw: { id: "r", seq: 2 } },
    ] as RawMessage[]);
    expect(r[0].tools?.[0]).toMatchObject({ resultStatus: "error", resultText: "exit 1" });
  });
});

describe("Workforce briefings in the coordinator's chat", () => {
  it("shows the headline as a notice, never as a message from the founder", () => {
    const rows = mapHistory([
      { role: "user", content: [{ type: "text", text: "[Workforce update] The goal \"Map the repo\" is waiting on the founder.\n(The founder did not write this message.)\n\nWhere the team got stuck:\n- x" }], __openclaw: { id: "u", seq: 1 } },
      { role: "assistant", content: [{ type: "text", text: "Se trabó porque no había acceso. ¿Ya funciona?" }], __openclaw: { id: "a", seq: 2 } },
    ] as RawMessage[]);
    expect(rows[0]).toMatchObject({ role: "other", notice: true, text: "The goal \"Map the repo\" is waiting on the founder." });
    expect(rows.some((r) => r.role === "user")).toBe(false);
    expect(rows[1]).toMatchObject({ role: "assistant", text: "Se trabó porque no había acceso. ¿Ya funciona?" });
  });
});

