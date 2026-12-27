import { NextResponse } from "next/server";
import { api, parseJson } from "@/server/http/handler";
import { employeePatchSchema } from "@/domain/schemas";
import { archiveEmployee, getEmployee, updateEmployee } from "@/server/services/employees";
import { pauseJobsForAgent } from "@/server/services/jobs";

export const dynamic = "force-dynamic";
type P = { id: string };
export const GET = api<P>(async (_req, { id }) => NextResponse.json({ employee: getEmployee(id) }));
export const PATCH = api<P>(async (req, { id }) => {
  const patch = await parseJson(req, employeePatchSchema.strict());
  return NextResponse.json({ employee: await updateEmployee(id, patch) });
});
// Archive (not hard delete): pauses jobs, revokes delegation, keeps runtime data.
export const DELETE = api<P>(async (_req, { id }) => NextResponse.json({ employee: await archiveEmployee(id, pauseJobsForAgent) }));
