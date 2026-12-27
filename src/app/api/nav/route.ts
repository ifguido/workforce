import { NextResponse } from "next/server";
import { api } from "@/server/http/handler";
import { navState } from "@/server/services/nav";

export const dynamic = "force-dynamic";
export const GET = api(async () => NextResponse.json(navState()));
