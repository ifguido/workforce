import { NextResponse } from "next/server";
import { api } from "@/server/http/handler";
import { PROVIDERS } from "@/server/services/provider";

export const dynamic = "force-dynamic";
export const GET = api(async () => NextResponse.json({ providers: PROVIDERS }));
