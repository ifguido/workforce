import { NextResponse } from "next/server";
import { z } from "zod";
import { api, parseJson } from "@/server/http/handler";
import { decideProposal } from "@/server/services/ledger";

export const dynamic = "force-dynamic";
type P = { id: string };
export const POST = api<P>(async (req, { id }) => {
  const b = await parseJson(req, z.object({ decision: z.enum(["approve", "reject"]), note: z.string().trim().max(2000).optional() }).strict());
  return NextResponse.json({ proposal: decideProposal(id, b.decision, b.note) });
});
