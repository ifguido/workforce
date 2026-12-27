// Local operator auth (T0: trusted single operator). First start requires a random
// setup token stored with 0600 permissions in the data volume; then a password.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { eq, lt } from "drizzle-orm";
import { db, schema } from "../db";
import { serverConfig } from "../config";
import { AppError, errors } from "../../domain/errors";

export const SESSION_COOKIE = "wf_session";
const SESSION_TTL_MS = 7 * 24 * 3600_000;
const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

function getSetting<T>(key: string): T | undefined {
  const r = db().select().from(schema.settings).where(eq(schema.settings.key, key)).get();
  return r ? (JSON.parse(r.valueJson) as T) : undefined;
}
function setSetting(key: string, value: unknown) {
  db().insert(schema.settings).values({ key, valueJson: JSON.stringify(value) })
    .onConflictDoUpdate({ target: schema.settings.key, set: { valueJson: JSON.stringify(value) } }).run();
}

export function isSetUp(): boolean {
  return Boolean(getSetting<{ hash: string }>("auth.password"));
}

function setupTokenPath() {
  return path.join(/*turbopackIgnore: true*/ serverConfig().dataDir, "setup-token");
}

/** Creates the one-time setup token file if needed. Never logs or returns the token. */
export function ensureSetupToken(): string {
  const p = setupTokenPath();
  if (!fs.existsSync(p)) {
    fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 });
    fs.writeFileSync(p, crypto.randomBytes(24).toString("base64url") + "\n", { mode: 0o600, flag: "wx" });
  }
  return p;
}

function hashPassword(password: string, salt = crypto.randomBytes(16)) {
  const key = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return { salt: salt.toString("base64"), hash: key.toString("base64") };
}

function timingEqual(a: string, b: string) {
  const ab = Buffer.from(a), bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

// Naive in-memory limiter for auth endpoints (single process, loopback-only deployment).
const attempts = new Map<string, number[]>();
export function rateLimit(key: string, max = 5, windowMs = 60_000) {
  const t = Date.now();
  const list = (attempts.get(key) ?? []).filter((x) => t - x < windowMs);
  list.push(t);
  attempts.set(key, list);
  if (list.length > max) throw new AppError(429, "RATE_LIMITED", "Too many attempts; wait a minute", true);
}

export function completeSetup(setupToken: string, password: string) {
  if (isSetUp()) throw errors.conflict("Already set up");
  const p = ensureSetupToken();
  const expected = fs.readFileSync(p, "utf8").trim();
  if (!timingEqual(setupToken.trim(), expected)) throw new AppError(401, "INVALID_SETUP_TOKEN", "Setup token is not valid");
  setSetting("auth.password", hashPassword(password));
  fs.rmSync(p, { force: true });
  return createSession();
}

export function login(password: string) {
  const stored = getSetting<{ salt: string; hash: string }>("auth.password");
  if (!stored) throw errors.conflict("Setup required");
  const { hash } = hashPassword(password, Buffer.from(stored.salt, "base64"));
  if (!timingEqual(hash, stored.hash)) throw new AppError(401, "INVALID_CREDENTIALS", "Wrong password");
  return createSession();
}

function createSession() {
  const token = crypto.randomBytes(32).toString("base64url");
  const t = Date.now();
  db().delete(schema.authSessions).where(lt(schema.authSessions.expiresAt, t)).run();
  db().insert(schema.authSessions).values({ id: sha256(token), createdAt: t, expiresAt: t + SESSION_TTL_MS }).run();
  return { token, maxAgeSec: SESSION_TTL_MS / 1000 };
}

export function verifySession(token: string | undefined): boolean {
  if (!token) return false;
  const r = db().select().from(schema.authSessions).where(eq(schema.authSessions.id, sha256(token))).get();
  return Boolean(r && r.expiresAt > Date.now());
}

export function destroySession(token: string | undefined) {
  if (token) db().delete(schema.authSessions).where(eq(schema.authSessions.id, sha256(token))).run();
}
