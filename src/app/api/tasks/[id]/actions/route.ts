import { NextResponse } from "next/server";
import { z } from "zod";
import { api, parseJson } from "@/server/http/handler";
import { acceptTask, retryTask } from "@/server/services/ledger";
import { cancelTask, reparseTask } from "@/server/work/engine";

export const dynamic = "force-dynamic";
type P = { id: string };
export const POST = api<P>(async (req, { id }) => {
  const b = await parseJson(req, z.object({ action: z.enum(["cancel", "retry", "accept", "reparse"]), note: z.string().trim().min(1).max(2000).refine((s) => !/<!--|-->|workforce:managed/i.test(s)).optional() }).strict());
  const task = b.action === "cancel" ? await cancelTask(id) : b.action === "retry" ? retryTask(id, "founder", b.note) : b.action === "reparse" ? reparseTask(id) : acceptTask(id);
  return NextResponse.json({ task });
});
