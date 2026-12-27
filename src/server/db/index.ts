import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema";
import { serverConfig } from "../config";

type Db = BetterSQLite3Database<typeof schema>;
const g = globalThis as unknown as { __workforceDb?: Db };

function migrationsFolder() {
  const candidates = [
    path.resolve(/*turbopackIgnore: true*/ process.cwd(), "migrations"),
    path.resolve(/*turbopackIgnore: true*/ process.cwd(), "src/server/db/migrations"),
  ];
  return candidates.find((c) => fs.existsSync(path.join(/*turbopackIgnore: true*/ c, "meta/_journal.json"))) ?? candidates[0];
}

export function db(): Db {
  if (g.__workforceDb) return g.__workforceDb;
  const { dataDir } = serverConfig();
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  // Owner-only database files (db, -wal, -shm), whatever the process umask is.
  const umask = process.umask(0o077);
  const sqlite = new Database(path.join(/*turbopackIgnore: true*/ dataDir, "workforce.db"));
  sqlite.pragma("journal_mode = WAL"); // local disk volume only (MASTER_PLAN §3.3)
  process.umask(umask);
  for (const f of ["workforce.db", "workforce.db-wal", "workforce.db-shm"]) {
    try { fs.chmodSync(path.join(/*turbopackIgnore: true*/ dataDir, f), 0o600); } catch { /* not created yet */ }
  }
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const d = drizzle(sqlite, { schema });
  migrate(d, { migrationsFolder: migrationsFolder() });
  g.__workforceDb = d;
  return d;
}
export { schema };
