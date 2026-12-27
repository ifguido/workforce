import { NextResponse } from "next/server";
import { api } from "@/server/http/handler";
import { dashboard } from "@/server/services/dashboard";

export const dynamic = "force-dynamic";
export const GET = api(async () => NextResponse.json(await dashboard()));
