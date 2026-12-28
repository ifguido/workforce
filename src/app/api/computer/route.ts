import { NextResponse } from "next/server";
import { api } from "@/server/http/handler";
import { computerAccess } from "@/server/services/computer";

export const dynamic = "force-dynamic";
export const GET = api(async () => NextResponse.json(await computerAccess()));
