import { NextResponse } from "next/server";
import { inArray } from "drizzle-orm";
import { api } from "@/server/http/handler";
import { deliverablesFor, getGoal, goalTasks } from "@/server/services/ledger";
import { db, schema } from "@/server/db";

export const dynamic = "force-dynamic";
type P = { id: string };
export const GET = api<P>(async (_req, { id }) => {
  const goal = getGoal(id);
  const tasks = goalTasks(id);
  const subjects = [id, ...tasks.map((t) => t.id), ...(goal.proposalId ? [goal.proposalId] : [])];
  const decisions = db().select().from(schema.decisions).where(inArray(schema.decisions.subjectId, subjects)).all().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const events = db().select().from(schema.events).where(inArray(schema.events.subjectId, subjects)).all().sort((a, b) => a.at.localeCompare(b.at));
  const proposal = goal.proposalId ? db().select().from(schema.proposals).where(inArray(schema.proposals.id, [goal.proposalId])).get() ?? null : null;
  return NextResponse.json({ goal, tasks, deliverables: deliverablesFor({ goalId: id }), decisions, events, proposal: proposal ? { ...proposal, body: JSON.parse(proposal.bodyJson) } : null });
});
