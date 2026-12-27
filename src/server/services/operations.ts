import crypto from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "../db";
import { redact } from "../security/redact";

const now = () => new Date().toISOString();

export function logOperation(kind: string, entityId: string | null, state: "pending" | "succeeded" | "failed" = "pending", safeError?: string): string {
  const id = crypto.randomUUID();
  db().insert(schema.operations).values({ id, kind, entityId, state, safeError: safeError ? redact(safeError).slice(0, 500) : null, createdAt: now(), updatedAt: now() }).run();
  return id;
}

export function finishOperation(id: string, state: "succeeded" | "failed", safeError?: string | null, runtimeId?: string) {
  db().update(schema.operations).set({ state, safeError: safeError ? redact(safeError).slice(0, 500) : null, runtimeId: runtimeId ?? null, updatedAt: now() }).where(eq(schema.operations.id, id)).run();
}

export function recentOperations(limit = 50) {
  return db().select().from(schema.operations).orderBy(desc(schema.operations.createdAt)).limit(limit).all();
}

export function findReceipt(requestId: string) {
  return db().select().from(schema.receipts).where(eq(schema.receipts.requestId, requestId)).get();
}
export function saveReceipt(requestId: string, kind: string, employeeId: string | null, runtimeRunId: string | null) {
  db().insert(schema.receipts).values({ requestId, kind, employeeId, runtimeRunId, createdAt: now() }).onConflictDoNothing().run();
}
