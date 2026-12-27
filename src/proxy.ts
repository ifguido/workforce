import { NextResponse, type NextRequest } from "next/server";

// Network-boundary checks that need no database:
//  - Host allowlist (DNS-rebinding protection for a loopback-bound app)
//  - Same-origin Origin header on state-changing requests (CSRF; cookies are also SameSite=Strict)
//  - Unauthenticated page requests go to /login (session validity is re-checked server-side)
const allowedHosts = (process.env.WORKFORCE_ALLOWED_HOSTS ?? "127.0.0.1:3000,localhost:3000")
  .split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);

const PUBLIC_PAGES = ["/login", "/setup"];

export function proxy(req: NextRequest) {
  const host = (req.headers.get("host") ?? "").toLowerCase();
  if (!allowedHosts.includes(host)) return new NextResponse("Host not allowed", { status: 421 });

  const method = req.method.toUpperCase();
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
    const origin = req.headers.get("origin");
    const ok = origin !== null && allowedHosts.some((h) => origin === `http://${h}` || origin === `https://${h}`);
    if (!ok) {
      return NextResponse.json({ error: { code: "FORBIDDEN", message: "Cross-origin request rejected", retryable: false } }, { status: 403 });
    }
  }

  const { pathname } = req.nextUrl;
  const hasSession = Boolean(req.cookies.get("wf_session")?.value);
  if (!pathname.startsWith("/api/") && !PUBLIC_PAGES.includes(pathname) && !hasSession) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  const res = NextResponse.next();
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
