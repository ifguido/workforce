// What the team already knows: briefs written once (for example, one read of a repository) and
// shared with every employee through their instructions, so nobody explores the same thing again.
import { eq } from "drizzle-orm";
import { db, schema } from "../db";

export interface Knowledge { taskId: string; title: string; by: string; at: string; content: string }
const KEY = "company.knowledge";
const KEEP = 3;
const CONTENT_MAX = 5000;

export function companyKnowledge(): Knowledge[] {
  const row = db().select().from(schema.settings).where(eq(schema.settings.key, KEY)).get();
  try { return row ? (JSON.parse(row.valueJson) as Knowledge[]) : []; } catch { return []; }
}

/** Keep the latest briefs; a newer brief with the same title replaces the older one. */
export function addKnowledge(k: Knowledge): Knowledge[] {
  const content = k.content.length > CONTENT_MAX ? `${k.content.slice(0, CONTENT_MAX)}\n\n[… shortened: the full brief is in Workforce]` : k.content;
  const next = [{ ...k, content }, ...companyKnowledge().filter((x) => x.taskId !== k.taskId && x.title.trim().toLowerCase() !== k.title.trim().toLowerCase())].slice(0, KEEP);
  const valueJson = JSON.stringify(next);
  db().insert(schema.settings).values({ key: KEY, valueJson }).onConflictDoUpdate({ target: schema.settings.key, set: { valueJson } }).run();
  return next;
}

const briefKey = (taskId: string) => `brief.task.${taskId}`;
export function markBriefTask(taskId: string) {
  db().insert(schema.settings).values({ key: briefKey(taskId), valueJson: "true" }).onConflictDoNothing().run();
}
export function isBriefTask(taskId: string): boolean {
  return Boolean(db().select().from(schema.settings).where(eq(schema.settings.key, briefKey(taskId))).get());
}
