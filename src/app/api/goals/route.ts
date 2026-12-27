import { NextResponse } from "next/server";
import { z } from "zod";
import { api, parseJson } from "@/server/http/handler";
import { createGoal, listGoals } from "@/server/services/ledger";
import { db, schema } from "@/server/db";

export const dynamic = "force-dynamic";
const noMarkers = (s: string) => !/<!--|-->|workforce:managed/i.test(s);
const goalInput = z.object({
  title: z.string().trim().min(3).max(160).refine(noMarkers).refine((s) => !/[\r\n]/.test(s), "single line"),
  detail: z.string().trim().max(4000).refine(noMarkers).default(""),
}).strict();

export const GET = api(async () => {
  const tasks = db().select().from(schema.tasks).all();
  return NextResponse.json({ goals: listGoals().map((g) => ({ ...g, tasks: tasks.filter((t) => t.goalId === g.id).length, done: tasks.filter((t) => t.goalId === g.id && t.kind === "work" && t.status === "done").length, work: tasks.filter((t) => t.goalId === g.id && t.kind === "work").length })) });
});
export const POST = api(async (req) => {
  const body = await parseJson(req, goalInput);
  return NextResponse.json({ goal: createGoal({ title: body.title, detail: body.detail || body.title }) }, { status: 201 });
});
