// Small founder requests (a list for a meeting, notes, a quick answer): the coordinator does them
// in its planning turn, with no team tasks, and the answer lands in its chat with the founder.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { mapHistory } from "@/server/runtime/normalize";
import { answerBlock, extractBlocks } from "@/server/work/protocol";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wf-answer-"));
process.env.WORKFORCE_DATA_DIR = dir;

type Ledger = typeof import("@/server/services/ledger");
type Engine = typeof import("@/server/work/engine");
let L: Ledger;
let E: Engine;
let coordId = "";

// A stand-in Gateway: chat.history returns the reply we set; chat.inject is recorded.
const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
let reply = "";
let history: unknown[] | null = null; // when set, chat.history returns these rows instead of the reply
(globalThis as unknown as { __workforceRuntime: unknown }).__workforceRuntime = {
  call: async (method: string, params: Record<string, unknown>) => {
    calls.push({ method, params });
    if (method === "chat.history" && history) return { messages: history, sessionInfo: { activeRunIds: [] } };
    if (method === "chat.history") return { messages: [{ role: "assistant", runId: "run-1", content: [{ type: "text", text: reply }], usage: { input: 900, output: 120 } }], sessionInfo: { activeRunIds: [] } };
    return { ok: true };
  },
};

beforeAll(async () => {
  const { db, schema } = await import("@/server/db");
  L = await import("@/server/services/ledger");
  E = await import("@/server/work/engine");
  const ts = new Date().toISOString();
  coordId = crypto.randomUUID();
  db().insert(schema.employees).values([
    { id: coordId, runtimeAgentId: "t-alfred", name: "Alfred", title: "Chief of Staff", mission: "m", status: "ready", roleKey: "chief-of-staff", mainSessionKey: "agent:t-alfred:main", createdAt: ts, updatedAt: ts },
    { id: crypto.randomUUID(), runtimeAgentId: "t-nora", name: "Nora", title: "CTO", mission: "m", status: "ready", managerId: coordId, createdAt: new Date(Date.now() + 1).toISOString(), updatedAt: ts },
  ]).run();
});

function runningPlan(goalId: string) {
  const plan = L.goalTasks(goalId).find((t) => t.kind === "plan")!;
  L.setTask(plan.id, { status: "running", attempts: 1, sessionKey: "agent:t-alfred:wf-plan", runId: "run-1", startedAt: new Date().toISOString() });
  return L.getTask(plan.id);
}

const LIST = "**Reunión con un cliente**\n\n1. Repasar la demo del panel.\n2. Acordar la fecha de la próxima entrega.";

describe("direct answers", () => {
  it("parses the answer block", () => {
    const x = extractBlocks(`${LIST}\n\n\`\`\`workforce\n{"type":"answer","summary":"Lista para la reunión"}\n\`\`\``);
    expect(x.blocks).toEqual([{ type: "answer", summary: "Lista para la reunión" }]);
    expect(x.body).toBe(LIST);
    expect(answerBlock.safeParse({ type: "answer", summary: "" }).success).toBe(false);
  });

  it("asks the coordinator to do small founder requests itself, but not approved proposals", () => {
    const g = L.createGoal({ title: "Reunión con un cliente", detail: "Hoy tengo una reunión, anotá: 1- Repasar la demo" });
    const plan = L.goalTasks(g.id).find((t) => t.kind === "plan")!;
    const coord = E.buildMessage(plan, { id: coordId } as never);
    expect(coord).toContain("First decide whether this needs the team");
    expect(coord).toContain('"type":"answer"');
    L.updateGoalRow(g.id, { status: "cancelled" });

    const p = L.createGoal({ title: "Initiative", detail: "d", origin: "proposal" });
    const pplan = L.goalTasks(p.id).find((t) => t.kind === "plan")!;
    const msg = E.buildMessage(pplan, { id: coordId } as never);
    expect(msg).not.toContain('"type":"answer"');
    expect(msg).toContain("Do not do the work yourself");
    L.updateGoalRow(p.id, { status: "cancelled" });
  });

  it("closes the request with the answer, makes no tasks, and puts it in the coordinator's chat", async () => {
    const g = L.createGoal({ title: "Hoy tengo una reunión con un cliente", detail: "Hoy tengo una reunión con un cliente, te dejo puntos para anotar:\n1- Repasar la demo del panel" });
    reply = `${LIST}\n\n\`\`\`workforce\n{"type":"answer","summary":"Lista para la reunión con el cliente"}\n\`\`\``;
    calls.length = 0;
    await E.settle(runningPlan(g.id));

    expect(L.getGoal(g.id)).toMatchObject({ status: "done", summary: "Lista para la reunión con el cliente" });
    const ts = L.goalTasks(g.id);
    expect(ts.filter((t) => t.kind === "work")).toHaveLength(0);
    expect(ts.find((t) => t.kind === "plan")).toMatchObject({ status: "done", inputTokens: 900, outputTokens: 120 });

    const injects = calls.filter((c) => c.method === "chat.inject");
    expect(injects).toHaveLength(2);
    expect(injects[0].params).toMatchObject({ sessionKey: "agent:t-alfred:main", label: "Workforce" });
    expect(String(injects[0].params.message)).toContain("Alfred answered your request directly");
    expect(String(injects[0].params.message)).toContain("Repasar la demo del panel");
    expect(injects[1].params).toMatchObject({ sessionKey: "agent:t-alfred:main", message: LIST });
    expect(injects[1].params.label).toBeUndefined();
  });

  it("an approved proposal cannot be closed with an answer: it needs a plan", async () => {
    const g = L.createGoal({ title: "Proposal goal", detail: "d", origin: "proposal" });
    reply = `Hecho.\n\n\`\`\`workforce\n{"type":"answer","summary":"x"}\n\`\`\``;
    calls.length = 0;
    await E.settle(runningPlan(g.id));
    expect(L.getGoal(g.id).status).toBe("planning");
    expect(L.goalTasks(g.id).find((t) => t.kind === "plan")!.status).toBe("needs_review");
    expect(calls.some((c) => c.method === "chat.inject")).toBe(false);
    L.updateGoalRow(g.id, { status: "cancelled" });
  });
});

describe("the answer in the chat", () => {
  it("shows the injected answer as its own message from the coordinator, after a one-line notice", () => {
    const at = Date.now();
    const out = mapHistory([
      { role: "assistant", content: [{ type: "text", text: "Earlier reply" }], timestamp: at },
      { role: "assistant", model: "gateway-injected", content: [{ type: "text", text: "[Workforce]\n\nAlfred answered your request directly. Request: \"…\"" }], timestamp: at + 1 },
      { role: "assistant", model: "gateway-injected", content: [{ type: "text", text: LIST }], timestamp: at + 2 },
      { role: "assistant", model: "gateway-injected", content: [{ type: "text", text: "Second injected" }], timestamp: at + 3 },
    ] as never);
    expect(out.map((m) => [m.role, m.notice ?? false])).toEqual([["assistant", false], ["other", true], ["assistant", false], ["assistant", false]]);
    expect(out[2].text).toBe(LIST);
  });
});

describe("the AI subscription's usage limit", () => {
  it("puts the task back in the queue without spending an attempt, and it does not need the founder", async () => {
    const { needsAttention } = await import("@/server/services/nav");
    const { db, schema } = await import("@/server/db");
    const g = L.createGoal({ title: "Reportes iniciales", detail: "d" });
    const plan = L.goalTasks(g.id).find((t) => t.kind === "plan")!;
    L.setTask(plan.id, { status: "done" });
    L.updateGoalRow(g.id, { status: "reviewing" });
    const review = L.createTask({ goalId: g.id, kind: "review", title: "Review: Reportes iniciales", detail: "d", assigneeId: coordId, requesterId: null, status: "running", position: 99 });
    L.setTask(review.id, { attempts: 1, sessionKey: "agent:t-alfred:wf-review", runId: "run-9", startedAt: new Date(Date.now() - 60_000).toISOString() });
    history = [
      { role: "user", content: [{ type: "text", text: "[Workforce task] Review" }] },
      { role: "custom", customType: "run-failed-before-reply", openclawRunError: { runId: "run-9", summary: "The AI service needs a short break. Error details: Codex error: The usage limit has been reached" } },
    ];
    await E.settle(L.getTask(review.id));
    history = null;

    const t = L.getTask(review.id);
    expect(t).toMatchObject({ status: "queued", attempts: 0, runId: null, blockedReason: E.LIMIT_WAIT });
    const all = () => db().select().from(schema.tasks).all();
    expect(needsAttention([L.getGoal(g.id)] as never, all(), []).length).toBe(0);
    L.updateGoalRow(g.id, { status: "cancelled" });
  });
});
