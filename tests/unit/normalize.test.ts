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
