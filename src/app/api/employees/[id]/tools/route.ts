import { NextResponse } from "next/server";
import { api } from "@/server/http/handler";
import { effectiveTools } from "@/server/services/employees";

export const dynamic = "force-dynamic";
type P = { id: string };
export const GET = api<P>(async (_req, { id }) => NextResponse.json(await effectiveTools(id)));
