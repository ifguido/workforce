// Company profile and departments. One company per Workforce install.
import { eq } from "drizzle-orm";
import { DEPARTMENTS, companyProfileSchema, emptyProfile, type CompanyProfile, type Department } from "@workforce/company";
import { db, schema } from "../db";
import { errors } from "../../domain/errors";

const now = () => new Date().toISOString();

export interface CompanyState { profile: CompanyProfile; departments: Department[]; exists: boolean }

export function getCompany(): CompanyState {
  const r = db().select().from(schema.company).where(eq(schema.company.id, 1)).get();
  if (!r) return { profile: emptyProfile(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"), departments: DEPARTMENTS.filter((d) => d.key === "leadership"), exists: false };
  const parsed = companyProfileSchema.safeParse(JSON.parse(r.profileJson));
  return { profile: parsed.success ? (parsed.data as CompanyProfile) : emptyProfile(), departments: JSON.parse(r.departmentsJson) as Department[], exists: true };
}

export function saveCompany(profile: CompanyProfile, departments: Department[]): CompanyState {
  const p = companyProfileSchema.safeParse(profile);
  if (!p.success) throw errors.validation("Invalid company profile", { issues: p.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`) });
  const t = now();
  const values = { id: 1, profileJson: JSON.stringify(p.data), departmentsJson: JSON.stringify(departments), updatedAt: t };
  db().insert(schema.company).values({ ...values, createdAt: t }).onConflictDoUpdate({ target: schema.company.id, set: values }).run();
  return getCompany();
}

export function departmentName(key: string | null | undefined): string | undefined {
  if (!key) return undefined;
  return getCompany().departments.find((d) => d.key === key)?.name ?? DEPARTMENTS.find((d) => d.key === key)?.name ?? key;
}
