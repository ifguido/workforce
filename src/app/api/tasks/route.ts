import { NextResponse } from "next/server";
import { api } from "@/server/http/handler";
import { listTasks } from "@/server/services/ledger";

export const dynamic = "force-dynamic";
export const GET = api(async (req) => {
  const url = new URL(req.url);
  const status = url.searchParams.get("status")?.split(",").filter(Boolean);
  const assigneeId = url.searchParams.get("employeeId") ?? undefined;
  return NextResponse.json({ tasks: listTasks({ status, assigneeId, limit: 200 }) });
});
