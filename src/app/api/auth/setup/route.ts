import { NextResponse } from "next/server";
import { z } from "zod";
import { api, parseJson } from "@/server/http/handler";
import { completeSetup, rateLimit, SESSION_COOKIE } from "@/server/auth/session";

const schema = z.object({ setupToken: z.string().min(10).max(200), password: z.string().min(12).max(200) });
export const POST = api(async (req) => {
  rateLimit("setup");
  const { setupToken, password } = await parseJson(req, schema);
  const s = completeSetup(setupToken, password);
  const res = NextResponse.json({ ok: true }, { status: 201 });
  res.cookies.set(SESSION_COOKIE, s.token, { httpOnly: true, sameSite: "strict", secure: req.nextUrl.protocol === "https:", path: "/", maxAge: s.maxAgeSec });
  return res;
}, { auth: false });
