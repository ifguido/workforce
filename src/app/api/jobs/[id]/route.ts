import { NextResponse } from "next/server";
import { api, parseJson } from "@/server/http/handler";
import { jobPatchSchema } from "@/domain/schemas";
import { deleteJob, getJob, updateJob } from "@/server/services/jobs";

export const dynamic = "force-dynamic";
type P = { id: string };
export const GET = api<P>(async (_req, { id }) => NextResponse.json({ job: await getJob(id) }));
export const PATCH = api<P>(async (req, { id }) => NextResponse.json({ job: await updateJob(id, await parseJson(req, jobPatchSchema.strict())) }));
export const DELETE = api<P>(async (_req, { id }) => {
  await deleteJob(id);
  return new Response(null, { status: 204 });
});
