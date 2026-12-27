import { NextResponse } from "next/server";
import { api, parseJson } from "@/server/http/handler";
import { runJobSchema } from "@/domain/schemas";
import { runJobNow } from "@/server/services/jobs";

type P = { id: string };
// 202: enqueued, not completed. Poll /api/runs?jobId= for the terminal state.
export const POST = api<P>(async (req, { id }) => {
  const { requestId } = await parseJson(req, runJobSchema);
  return NextResponse.json(await runJobNow(id, requestId), { status: 202 });
});
