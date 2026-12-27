import { NextResponse } from "next/server";
import { api } from "@/server/http/handler";
import { health, appInfo } from "@/server/services/health";

export const dynamic = "force-dynamic";
export const GET = api(async () => NextResponse.json({ runtime: await health(), app: appInfo() }));
