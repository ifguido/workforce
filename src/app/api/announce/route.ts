import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { api, parseJson } from "@/server/http/handler";
import { db, schema } from "@/server/db";
import { runtime } from "@/server/runtime/openclaw-adapter";
import { recordDecision, recordEvent } from "@/server/services/ledger";

export const dynamic = "force-dynamic";
// An announcement is written into each employee's main conversation without starting a run
// (chat.inject): everyone sees it next time they work, and it costs no tokens.
export const POST = api(async (req) => {
  const b = await parseJson(req, z.object({ text: z.string().trim().min(3).max(4000).refine((s) => !/<!--|-->|workforce:managed/i.test(s)), department: z.string().max(40).optional() }).strict());
  const rows = db().select().from(schema.employees).where(eq(schema.employees.status, "ready")).all().filter((r) => !b.department || r.department === b.department);
  const results: Array<{ name: string; ok: boolean }> = [];
  for (const r of rows) {
    try {
      await runtime().call("chat.inject", { sessionKey: r.mainSessionKey ?? `agent:${r.runtimeAgentId}:main`, agentId: r.runtimeAgentId, message: `Announcement from the founder${b.department ? ` to ${b.department}` : " to the whole company"}:\n\n${b.text}`, label: "Founder announcement" });
      results.push({ name: r.name, ok: true });
    } catch {
      results.push({ name: r.name, ok: false });
    }
  }
  recordDecision("company", "1", "announcement", "founder", b.text.slice(0, 300));
  recordEvent("announcement", "company", "1", null, `Announcement sent to ${results.filter((x) => x.ok).length}/${results.length} employees`);
  return NextResponse.json({ results });
});
