import { NextResponse } from "next/server";
import { z } from "zod";
import { api, parseJson } from "@/server/http/handler";
import { login, rateLimit, SESSION_COOKIE } from "@/server/auth/session";

const schema = z.object({ password: z.string().min(1).max(200) });
export const POST = api(async (req) => {
  rateLimit("login");
  const { password } = await parseJson(req, schema);
  const s = login(password);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, s.token, { httpOnly: true, sameSite: "strict", secure: req.nextUrl.protocol === "https:", path: "/", maxAge: s.maxAgeSec });
  return res;
}, { auth: false });
