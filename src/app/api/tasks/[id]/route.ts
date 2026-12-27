import { NextResponse } from "next/server";
import { api } from "@/server/http/handler";
import { deliverablesFor, getTask } from "@/server/services/ledger";

export const dynamic = "force-dynamic";
type P = { id: string };
export const GET = api<P>(async (_req, { id }) => NextResponse.json({ task: getTask(id), deliverables: deliverablesFor({ taskId: id }) }));
