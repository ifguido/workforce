import { NextResponse } from "next/server";
import { z } from "zod";
import { api } from "@/server/http/handler";
import { PROVIDER_IDS, providerModels } from "@/server/services/provider";
import { errors } from "@/domain/errors";

export const dynamic = "force-dynamic";
export const GET = api(async (req) => {
  const p = z.enum(PROVIDER_IDS).safeParse(new URL(req.url).searchParams.get("provider"));
  if (!p.success) throw errors.validation("Unknown provider");
  return NextResponse.json(await providerModels(p.data));
});
