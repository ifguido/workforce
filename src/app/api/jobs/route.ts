import { NextResponse } from "next/server";
import { api, parseJson } from "@/server/http/handler";
import { jobInputSchema } from "@/domain/schemas";
import { createJob, listJobs } from "@/server/services/jobs";

export const dynamic = "force-dynamic";
export const GET = api(async (req) => NextResponse.json({ jobs: await listJobs(req.nextUrl.searchParams.get("employeeId") ?? undefined) }));
export const POST = api(async (req) => {
  const input = await parseJson(req, jobInputSchema);
  return NextResponse.json({ job: await createJob(input) }, { status: 201 });
});
