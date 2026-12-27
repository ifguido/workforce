import { NextResponse } from "next/server";
import { z } from "zod";
import { api, parseJson } from "@/server/http/handler";
import { PROVIDER_IDS, setProviderKey } from "@/server/services/provider";

export const dynamic = "force-dynamic";
// The key is forwarded once to the local Gateway and never stored, logged or echoed by Workforce.
export const POST = api(async (req) => {
  const b = await parseJson(req, z.object({ provider: z.enum(PROVIDER_IDS), apiKey: z.string().trim().min(8).max(512).regex(/^\S+$/, "no spaces") }).strict(), 4_000);
  return NextResponse.json(await setProviderKey(b.provider, b.apiKey));
});
