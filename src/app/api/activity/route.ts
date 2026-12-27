import { NextResponse } from "next/server";
import { api } from "@/server/http/handler";
import { activityFeed } from "@/server/services/activity";

export const dynamic = "force-dynamic";
export const GET = api(async () => NextResponse.json({ items: await activityFeed() }));
