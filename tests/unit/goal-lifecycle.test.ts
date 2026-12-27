// Goal state machine against a real SQLite ledger in a temp dir (no runtime calls).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wf-goal-"));
process.env.WORKFORCE_DATA_DIR = dir;

type Ledger = typeof import("@/server/services/ledger");
type Engine = typeof import("@/server/work/engine");
let L: Ledger;
let E: Engine;
let coordId = "";
let workerId = "";

beforeAll(async () => {
  const { db, schema } = await import("@/server/db");
  L = await import("@/server/services/ledger");
  E = await import("@/server/work/engine");
  const ts = new Date().toISOString();
  coordId = crypto.randomUUID();
  workerId = crypto.randomUUID();
  db().insert(schema.employees).values([
    { id: coordId, runtimeAgentId: "t-coord", name: "Alfred", title: "Chief of Staff", mission: "m", status: "ready", roleKey: "chief-of-staff", createdAt: ts, updatedAt: ts },
    { id: workerId, runtimeAgentId: "t-dana", name: "Dana", title: "Data Analyst", mission: "m", status: "ready", managerId: coordId, createdAt: new Date(Date.now() + 1).toISOString(), updatedAt: ts },
  ]).run();
});

function goalWithWork(title: string, statuses: string[]) {
  const g = L.createGoal({ title, detail: "d" });
  const plan = L.goalTasks(g.id).find((t) => t.kind === "plan")!;
  L.setTask(plan.id, { status: "done" });
  const work = statuses.map((s, i) => L.createTask({ goalId: g.id, kind: "work", title: `w${i}`, detail: "do it", assigneeId: workerId, requesterId: coordId, status: s as never, position: i + 1 }));
  L.updateGoalRow(g.id, { status: "active" });
  return { g, work };
}
const review = (goalId: string) => L.goalTasks(goalId).filter((t) => t.kind === "review").pop()!;

describe("goal lifecycle", () => {
  it("reviews when all work finished, ends as needs_input if something is blocked", () => {
    const { g } = goalWithWork("A", ["done", "blocked"]);
    E.advanceGoals();
    expect(L.getGoal(g.id).status).toBe("reviewing");
    L.setTask(review(g.id).id, { status: "done", resultSummary: "partial" });
    E.advanceGoals();
    expect(L.getGoal(g.id).status).toBe("needs_input");
  });

  it("retry with a note re-opens the goal and reviews again; done once nothing is stuck", () => {
    const { g, work } = goalWithWork("B", ["done", "blocked"]);
    E.advanceGoals();
    L.setTask(review(g.id).id, { status: "done" });
    E.advanceGoals();
    expect(L.getGoal(g.id).status).toBe("needs_input");
    const t = L.retryTask(work[1].id, "founder", "Trials last month: 120; paid: 9");
    expect(t.status).toBe("queued");
    expect(t.detail).toContain("New information from the founder");
    expect(L.getGoal(g.id).status).toBe("active");
    E.advanceGoals();
    expect(L.getGoal(g.id).status).toBe("active"); // still waiting for the re-run
    L.setTask(work[1].id, { status: "done" });
    E.advanceGoals();
    expect(L.getGoal(g.id).status).toBe("reviewing");
    const reviews = L.goalTasks(g.id).filter((x) => x.kind === "review");
    expect(reviews).toHaveLength(2);
    L.setTask(reviews[1].id, { status: "done" });
    E.advanceGoals();
    expect(L.getGoal(g.id).status).toBe("done");
  });

  it("a task re-run during the review is not lost: the goal reviews again", () => {
    const { g, work } = goalWithWork("C", ["done", "done"]);
    E.advanceGoals();
    expect(L.getGoal(g.id).status).toBe("reviewing");
    L.setTask(work[1].id, { status: "queued" }); // founder re-ran it while the review was running
    L.setTask(review(g.id).id, { status: "done" });
    E.advanceGoals();
    expect(L.getGoal(g.id).status).toBe("active");
    L.setTask(work[1].id, { status: "done" });
    E.advanceGoals();
    expect(L.getGoal(g.id).status).toBe("reviewing");
  });

  it("accepting the blocked task closes a needs_input goal", () => {
    const { g, work } = goalWithWork("D", ["done", "blocked"]);
    E.advanceGoals();
    L.setTask(review(g.id).id, { status: "done" });
    E.advanceGoals();
    L.acceptTask(work[1].id);
    E.advanceGoals();
    expect(L.getGoal(g.id).status).toBe("done");
  });

  it("all work cancelled cancels the goal", () => {
    const { g } = goalWithWork("E", ["cancelled", "cancelled"]);
    E.advanceGoals();
    expect(L.getGoal(g.id).status).toBe("cancelled");
  });
});
