import { NextResponse } from "next/server";
import { api } from "@/server/http/handler";
import { listRuns } from "@/server/services/jobs";

export const dynamic = "force-dynamic";
export const GET = api(async (req) => {
  const sp = req.nextUrl.searchParams;
  const jobId = sp.get("jobId") ?? undefined;
  const employeeId = sp.get("employeeId") ?? undefined;
  const runs = await listRuns({ jobId, limit: 100 });
  return NextResponse.json({ runs: employeeId ? runs.filter((r) => r.employeeId === employeeId) : runs });
});
