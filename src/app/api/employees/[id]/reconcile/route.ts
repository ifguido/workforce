import { NextResponse } from "next/server";
import { api } from "@/server/http/handler";
import { provision } from "@/server/services/employees";

type P = { id: string };
export const POST = api<P>(async (_req, { id }) => NextResponse.json({ employee: await provision(id) }, { status: 202 }));
