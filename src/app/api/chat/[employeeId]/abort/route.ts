import { NextResponse } from "next/server";
import { api, parseJson } from "@/server/http/handler";
import { abortSchema } from "@/domain/schemas";
import { abortRun } from "@/server/services/chat";

type P = { employeeId: string };
export const POST = api<P>(async (req, { employeeId }) => {
  const { runId } = await parseJson(req, abortSchema);
  return NextResponse.json(await abortRun(employeeId, runId), { status: 202 });
});
