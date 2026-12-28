import { z } from "zod";
import { INTEGRATIONS, WEEKDAY_KEYS, WORKFORCE_METRICS } from "./types";
import type { CompanyDoc } from "./types";
import { LIMITS, managerChain } from "./org";
import { roleByKey } from "./roles";

// Text that ends up in agent instructions: single-line where it is a label, and never able to
// forge the managed-block markers or HTML comments the app uses to delimit its section.
const safe = (max: number) => z.string().trim().max(max).refine((s) => !/<!--|-->|workforce:managed/i.test(s), "contains reserved markers");
const line = (max: number) => safe(max).refine((s) => !/[\r\n]/.test(s), "must be a single line");
const list = (max: number) => z.array(line(max)).max(LIMITS.maxListItems);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const key = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, "invalid key");

const metricSource = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("workforce"), metric: z.enum(Object.keys(WORKFORCE_METRICS) as [keyof typeof WORKFORCE_METRICS]) }),
  z.object({ kind: z.literal("integration"), integration: z.enum(Object.keys(INTEGRATIONS) as [keyof typeof INTEGRATIONS]) }),
]);

const kpi = z.object({ name: line(80).min(1), target: line(120), source: metricSource });

const jobSchedule = z.discriminatedUnion("preset", [
  z.object({ preset: z.literal("daily"), time: hhmm }),
  z.object({ preset: z.literal("weekdays"), time: hhmm }),
  z.object({ preset: z.literal("weekly"), day: z.enum(WEEKDAY_KEYS), time: hhmm }),
]);

const job = z.object({ name: line(80).min(1), schedule: jobSchedule, instructions: safe(2000).min(1) });

export const employeeSpecSchema = z.object({
  key,
  name: line(60).min(1),
  roleKey: z.string().min(1).max(60),
  title: line(80).min(1),
  department: key,
  reportsTo: key.nullable(),
  mission: safe(800),
  responsibilities: list(200),
  kpis: z.array(kpi).max(8),
  collaborators: z.array(key).max(LIMITS.maxEmployees),
  dailyTokenBudget: z.number().int().min(1_000).max(50_000_000).nullable(),
  jobs: z.array(job).max(5),
});

export const companyProfileSchema = z.object({
  name: line(80),
  description: safe(600),
  industry: line(80),
  goals: z.array(line(200)).max(LIMITS.maxGoals),
  context: safe(4000),
  tools: list(80),
  dailyTokenBudget: z.number().int().min(1_000).max(50_000_000),
  // Optional with a default so profiles saved before it existed stay valid.
  companyDailyTokenBudget: z.number().int().min(10_000).max(500_000_000).default(600_000),
  approvals: z.enum(["founder", "auto"]),
  timezone: z.string().min(1).max(64),
});

export const companyDocSchema = z.object({
  format: z.literal("workforce.company"),
  version: z.literal(1),
  company: companyProfileSchema,
  departments: z.array(z.object({ key, name: line(60).min(1), description: safe(300).optional() })).max(LIMITS.maxDepartments),
  employees: z.array(employeeSpecSchema).max(LIMITS.maxEmployees),
});

export interface OrgIssue { path: string; message: string; employee?: string }

/** Structural checks the schema cannot express. Empty array means the org is valid. */
export function orgIssues(doc: CompanyDoc): OrgIssue[] {
  const issues: OrgIssue[] = [];
  const keys = doc.employees.map((e) => e.key);
  const deptKeys = doc.departments.map((d) => d.key);
  const dup = <T,>(xs: T[]) => xs.filter((x, i) => xs.indexOf(x) !== i);
  for (const k of new Set(dup(keys))) issues.push({ path: "employees", message: `Duplicate employee key "${k}"`, employee: k });
  for (const n of new Set(dup(doc.employees.map((e) => e.name.trim().toLowerCase())))) issues.push({ path: "employees", message: `Two employees are called "${n}"` });
  for (const k of new Set(dup(deptKeys))) issues.push({ path: "departments", message: `Duplicate department "${k}"` });
  for (const e of doc.employees) {
    if (!roleByKey(e.roleKey) && e.roleKey !== "custom") issues.push({ path: "roleKey", message: `${e.name}: unknown role`, employee: e.key });
    if (!deptKeys.includes(e.department)) issues.push({ path: "department", message: `${e.name}: department "${e.department}" does not exist`, employee: e.key });
    if (e.reportsTo && !keys.includes(e.reportsTo)) issues.push({ path: "reportsTo", message: `${e.name}: manager not found`, employee: e.key });
    if (managerChain(doc.employees, e.key) === null) issues.push({ path: "reportsTo", message: `${e.name}: reporting lines form a loop`, employee: e.key });
    for (const c of e.collaborators) {
      if (c === e.key) issues.push({ path: "collaborators", message: `${e.name} cannot ask themselves`, employee: e.key });
      else if (!keys.includes(c)) issues.push({ path: "collaborators", message: `${e.name}: colleague "${c}" not found`, employee: e.key });
    }
  }
  if (doc.employees.length && !doc.employees.some((e) => e.reportsTo === null)) issues.push({ path: "employees", message: "Someone must report to you (the founder)" });
  return issues;
}

export type ParseResult = { ok: true; doc: CompanyDoc } | { ok: false; errors: string[] };

/** Parses an imported company file: schema first, then org structure. */
export function parseCompanyDoc(input: unknown): ParseResult {
  const r = companyDocSchema.safeParse(input);
  if (!r.success) return { ok: false, errors: r.error.issues.slice(0, 20).map((i) => `${i.path.join(".") || "file"}: ${i.message}`) };
  const doc = r.data as CompanyDoc;
  const issues = orgIssues(doc);
  if (issues.length) return { ok: false, errors: issues.map((i) => i.message) };
  return { ok: true, doc };
}

export function serializeCompanyDoc(doc: CompanyDoc): string {
  return JSON.stringify(doc, null, 2) + "\n";
}
