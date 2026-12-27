import { NextResponse } from "next/server";
import { z } from "zod";
import { api, parseJson } from "@/server/http/handler";
import { planApply, saveDraft } from "@/server/services/org";

export const dynamic = "force-dynamic";
// Importing only stores a draft; nothing is provisioned until the founder applies it.
export const POST = api(async (req) => {
  const body = await parseJson(req, z.object({ doc: z.unknown() }).strict(), 400_000);
  const doc = saveDraft(body.doc);
  return NextResponse.json({ doc, plan: planApply(doc) });
});
