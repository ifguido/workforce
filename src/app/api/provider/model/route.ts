import { NextResponse } from "next/server";
import { z } from "zod";
import { api, parseJson } from "@/server/http/handler";
import { setDefaultModel } from "@/server/services/provider";

export const dynamic = "force-dynamic";
export const POST = api(async (req) => {
  const b = await parseJson(req, z.object({ model: z.string().trim().min(3).max(200).regex(/^[a-z0-9-]+\/[\w.:@/-]+$/i) }).strict());
  return NextResponse.json(await setDefaultModel(b.model));
});
