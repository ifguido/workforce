import { NextResponse } from "next/server";
import { api } from "@/server/http/handler";
import { destroySession, SESSION_COOKIE } from "@/server/auth/session";

export const POST = api(async (req) => {
  destroySession(req.cookies.get(SESSION_COOKIE)?.value);
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}, { auth: false });
