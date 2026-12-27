import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { ZodError, type ZodType } from "zod";
import { AppError, errors } from "../../domain/errors";
import { SESSION_COOKIE, verifySession } from "../auth/session";
import { redact } from "../security/redact";

export function errorResponse(e: unknown) {
  if (e instanceof ZodError) {
    const issues = e.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    return NextResponse.json({ error: { code: "VALIDATION_FAILED", message: "Invalid input", retryable: false, details: { issues } } }, { status: 422 });
  }
  if (e instanceof AppError) {
    return NextResponse.json(
      { error: { code: e.code, message: redact(e.message), retryable: e.retryable, operationId: e.operationId, details: e.details } },
      { status: e.status },
    );
  }
  console.error("[api] unexpected", redact(String((e as Error)?.stack ?? e)));
  return NextResponse.json({ error: { code: "INTERNAL", message: "Unexpected server error", retryable: false } }, { status: 500 });
}

export async function requireSession() {
  const jar = await cookies();
  if (!verifySession(jar.get(SESSION_COOKIE)?.value)) throw errors.unauthorized();
}

export async function parseJson<T>(req: NextRequest, schema: ZodType<T>, maxBytes = 64_000): Promise<T> {
  const ct = req.headers.get("content-type") ?? "";
  if (!ct.includes("application/json")) throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Expected application/json");
  const text = await req.text();
  if (text.length > maxBytes) throw new AppError(413, "PAYLOAD_TOO_LARGE", "Request body too large");
  let body: unknown;
  try {
    body = JSON.parse(text || "{}");
  } catch {
    throw errors.validation("Malformed JSON");
  }
  return schema.parse(body);
}

type Ctx<P> = { params: Promise<P> };
export function api<P = Record<string, never>>(fn: (req: NextRequest, params: P) => Promise<Response>, opts: { auth?: boolean } = {}) {
  return async (req: NextRequest, ctx: Ctx<P>) => {
    try {
      if (opts.auth !== false) await requireSession();
      return await fn(req, await ctx.params);
    } catch (e) {
      return errorResponse(e);
    }
  };
}
