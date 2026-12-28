import { DEPARTMENTS, roleByKey } from "./roles";
import { defaultCollaborators, slugKey } from "./org";
import type { CompanyDoc, CompanyProfile, CompanyTemplate, EmployeeSpec } from "./types";

export const DEFAULT_DAILY_TOKEN_BUDGET = 200_000;
/** The whole company together, per day (colleague chats and the writer included). */
export const DEFAULT_COMPANY_DAILY_TOKEN_BUDGET = 600_000;

export const TEMPLATES: CompanyTemplate[] = [
  {
    key: "short",
    name: "Short team",
    tagline: "Five people: a Chief of Staff and one owner each for engineering, communications, marketing and support.",
    industry: "",
    description: "",
    goals: [],
    departments: ["leadership", "engineering", "communications", "marketing", "support"],
    roles: ["chief-of-staff", "cto", "communications-manager", "marketing-manager", "support-lead"],
  },
  {
    key: "saas",
    name: "SaaS company",
    tagline: "Product, engineering, growth, sales and data around a Chief of Staff.",
    industry: "Software as a Service",
    description: "A B2B software product sold by subscription.",
    goals: ["Reach product-market fit with a clear ideal customer", "Grow monthly recurring revenue predictably"],
    departments: ["leadership", "engineering", "product", "marketing", "sales", "data", "customer-success"],
    roles: ["chief-of-staff", "cto", "software-engineer", "qa-engineer", "devops-engineer", "product-manager", "marketing-manager", "growth-manager", "sales-manager", "data-analyst", "customer-success-manager"],
  },
  {
    key: "startup",
    name: "Lean startup",
    tagline: "Six people who cover the essentials, from idea to first customers.",
    industry: "Early-stage startup",
    description: "An early-stage company validating its product and first channel.",
    goals: ["Validate the problem with real users", "Land the first 10 paying customers"],
    departments: ["leadership", "engineering", "product", "marketing", "sales", "data"],
    roles: ["chief-of-staff", "cto", "product-manager", "growth-manager", "sales-manager", "data-analyst"],
  },
  {
    key: "agency",
    name: "Digital agency",
    tagline: "Strategy, content, performance and accounts for client work.",
    industry: "Marketing agency",
    description: "A services business delivering marketing for clients.",
    goals: ["Deliver measurable results for every client", "Grow retainers"],
    departments: ["leadership", "marketing", "communications", "sales", "data", "finance"],
    roles: ["chief-of-staff", "sales-manager", "marketing-manager", "communications-manager", "growth-manager", "data-analyst", "finance-manager", "executive-assistant"],
  },
  {
    key: "digital-business",
    name: "Online business",
    tagline: "E-commerce or digital products: acquisition, content, support and numbers.",
    industry: "E-commerce / digital products",
    description: "A business selling products or digital goods online.",
    goals: ["Increase conversion rate", "Grow repeat purchases"],
    departments: ["leadership", "marketing", "communications", "customer-success", "data", "finance"],
    roles: ["chief-of-staff", "marketing-manager", "growth-manager", "communications-manager", "customer-success-manager", "data-analyst", "finance-manager"],
  },
  {
    key: "blank",
    name: "Start from scratch",
    tagline: "Only a Chief of Staff. Add the people you need.",
    industry: "",
    description: "",
    goals: [],
    departments: ["leadership"],
    roles: ["chief-of-staff"],
  },
];

export function templateByKey(key: string): CompanyTemplate | undefined {
  return TEMPLATES.find((t) => t.key === key);
}

export function emptyProfile(timezone = "UTC"): CompanyProfile {
  return { name: "", description: "", industry: "", goals: [], context: "", tools: [], dailyTokenBudget: DEFAULT_DAILY_TOKEN_BUDGET, companyDailyTokenBudget: DEFAULT_COMPANY_DAILY_TOKEN_BUDGET, approvals: "founder", timezone };
}

/** A new employee spec from a role template; the caller places it in the org. */
export function employeeFromRole(roleKey: string, taken: string[], overrides: Partial<EmployeeSpec> = {}): EmployeeSpec {
  const role = roleByKey(roleKey);
  if (!role) throw new Error(`unknown role ${roleKey}`);
  const name = overrides.name ?? role.defaultName;
  return {
    key: overrides.key ?? slugKey(name, taken),
    name,
    roleKey: role.key,
    title: role.title,
    department: role.department,
    reportsTo: null,
    mission: role.mission,
    responsibilities: [...role.responsibilities],
    kpis: role.kpis.map((k) => ({ ...k })),
    collaborators: [],
    dailyTokenBudget: null,
    jobs: role.jobs.map((j) => ({ ...j })),
    ...overrides,
  };
}

/**
 * Builds a complete company from a template. Reporting: the first role (Chief of Staff) reports
 * to the founder; the first role of each department leads it and reports to the Chief of Staff;
 * the rest report to their department lead.
 */
export function companyFromTemplate(templateKey: string, profile: Partial<CompanyProfile> = {}): CompanyDoc {
  const t = templateByKey(templateKey);
  if (!t) throw new Error(`unknown template ${templateKey}`);
  const employees: EmployeeSpec[] = [];
  const leadOf = new Map<string, string>();
  for (const roleKey of t.roles) {
    const e = employeeFromRole(roleKey, employees.map((x) => x.key));
    const coordinator = employees[0];
    if (!coordinator) e.reportsTo = null;
    else if (!leadOf.has(e.department)) e.reportsTo = coordinator.key;
    else e.reportsTo = leadOf.get(e.department) ?? coordinator.key;
    if (!leadOf.has(e.department)) leadOf.set(e.department, e.key);
    employees.push(e);
  }
  const doc: CompanyDoc = {
    format: "workforce.company",
    version: 1,
    company: { ...emptyProfile(), industry: t.industry, description: t.description, goals: [...t.goals], ...profile },
    departments: DEPARTMENTS.filter((d) => t.departments.includes(d.key)).map((d) => ({ ...d })),
    employees,
  };
  return withDefaultCollaborators(doc);
}

export function withDefaultCollaborators(doc: CompanyDoc): CompanyDoc {
  const collab = defaultCollaborators(doc.employees);
  return { ...doc, employees: doc.employees.map((e) => ({ ...e, collaborators: collab.get(e.key) ?? [] })) };
}
