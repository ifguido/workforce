import { NextResponse } from "next/server";
import { z } from "zod";
import { api, parseJson } from "@/server/http/handler";
import { discardDraft, draftOrLive, planApply, saveDraft, applyProgress } from "@/server/services/org";

export const dynamic = "force-dynamic";
export const GET = api(async () => {
  const { doc, isDraft } = draftOrLive();
  let plan = null;
  try { plan = planApply(doc); } catch { plan = null; }
  return NextResponse.json({ doc, isDraft, plan, apply: applyProgress() });
});
export const PUT = api(async (req) => {
  const body = await parseJson(req, z.object({ doc: z.unknown() }).strict(), 400_000);
  const doc = saveDraft(body.doc);
  return NextResponse.json({ doc, isDraft: true, plan: planApply(doc) });
});
export const DELETE = api(async () => {
  discardDraft();
  return new Response(null, { status: 204 });
});
