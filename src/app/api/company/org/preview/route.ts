import { NextResponse } from "next/server";
import { z } from "zod";
import { parseCompanyDoc } from "@workforce/company";
import { api, parseJson } from "@/server/http/handler";
import { errors } from "@/domain/errors";
import { planApply } from "@/server/services/org";

export const dynamic = "force-dynamic";
export const POST = api(async (req) => {
  const body = await parseJson(req, z.object({ doc: z.unknown() }).strict(), 400_000);
  const p = parseCompanyDoc(body.doc);
  if (!p.ok) throw errors.validation("The company file is not valid", { issues: p.errors });
  return NextResponse.json({ plan: planApply(p.doc) });
});
