import { NextResponse } from "next/server";
import { api } from "@/server/http/handler";
import { runtime } from "@/server/runtime/openclaw-adapter";
import { health } from "@/server/services/health";

export const POST = api(async () => {
  const rt = runtime();
  const { admin } = rt.connections();
  if (admin.state !== "online") await admin.restart();
  await admin.waitReady(5_000).catch(() => undefined);
  return NextResponse.json({ runtime: await health() }, { status: 202 });
});
