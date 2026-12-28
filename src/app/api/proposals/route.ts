import { NextResponse } from "next/server";
import { api } from "@/server/http/handler";
import { listProposals, proposalSource } from "@/server/services/ledger";

export const dynamic = "force-dynamic";
export const GET = api(async () => NextResponse.json({ proposals: listProposals().map((p) => ({ ...p, body: JSON.parse(p.bodyJson), triage: p.triageJson ? JSON.parse(p.triageJson) : null, source: proposalSource(p) })) }));
