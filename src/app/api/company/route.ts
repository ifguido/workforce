import { NextResponse } from "next/server";
import { z } from "zod";
import { companyProfileSchema, type CompanyProfile, type Department } from "@workforce/company";
import { api, parseJson } from "@/server/http/handler";
import { getCompany, saveCompany } from "@/server/services/company";
import { rewriteAllInstructions } from "@/server/services/employees";
import { recordDecision } from "@/server/services/ledger";

export const dynamic = "force-dynamic";
export const GET = api(async () => NextResponse.json(getCompany()));
// Profile only; departments and people change through the org chart.
export const PUT = api(async (req) => {
  const body = await parseJson(req, z.object({ profile: companyProfileSchema }).strict());
  const cur = getCompany();
  const saved = saveCompany(body.profile as CompanyProfile, cur.departments as Department[]);
  recordDecision("company", "1", "profile_updated", "founder");
  await rewriteAllInstructions();
  return NextResponse.json(saved);
});
