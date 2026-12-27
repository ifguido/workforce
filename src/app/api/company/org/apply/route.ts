import { NextResponse } from "next/server";
import { z } from "zod";
import { parseCompanyDoc } from "@workforce/company";
import { api, parseJson } from "@/server/http/handler";
import { errors } from "@/domain/errors";
import { applyProgress, getDraft, startApply } from "@/server/services/org";

export const dynamic = "force-dynamic";
export const GET = api(async () => NextResponse.json({ apply: applyProgress() }));
export const POST = api(async (req) => {
  const body = await parseJson(req, z.object({ doc: z.unknown().optional(), archiveRemoved: z.boolean().default(false) }).strict(), 400_000);
  const source = body.doc ?? getDraft();
  if (!source) throw errors.validation("Nothing to apply: edit the org chart first");
  const p = parseCompanyDoc(source);
  if (!p.ok) throw errors.validation("The company file is not valid", { issues: p.errors });
  return NextResponse.json({ apply: startApply(p.doc, { archiveRemoved: body.archiveRemoved }) }, { status: 202 });
});
