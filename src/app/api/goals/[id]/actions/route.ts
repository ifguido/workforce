import { NextResponse } from "next/server";
import { z } from "zod";
import { api, parseJson } from "@/server/http/handler";
import { approvePlan, pauseGoal, replan, resumeGoal } from "@/server/services/ledger";
import { cancelGoal } from "@/server/work/engine";

export const dynamic = "force-dynamic";
type P = { id: string };
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve") }),
  z.object({ action: z.literal("replan"), note: z.string().trim().min(3).max(2000) }),
  z.object({ action: z.literal("pause") }),
  z.object({ action: z.literal("resume") }),
  z.object({ action: z.literal("cancel") }),
]);
export const POST = api<P>(async (req, { id }) => {
  const b = await parseJson(req, body);
  const goal = b.action === "approve" ? approvePlan(id)
    : b.action === "replan" ? replan(id, b.note)
    : b.action === "pause" ? pauseGoal(id)
    : b.action === "resume" ? resumeGoal(id)
    : await cancelGoal(id);
  return NextResponse.json({ goal });
});
