// The company file is the contract between the public builder, the app and backups.
// Every metric declares where its data comes from: Workforce itself (real, from the work
// ledger and the runtime) or an external integration that is not connected yet.

export type DepartmentKey = string;

export const WORKFORCE_METRICS = {
  tasks_completed: "Tasks completed",
  deliverables: "Deliverables delivered",
  proposals_submitted: "Proposals submitted",
  proposals_approved: "Proposals approved",
  blocked_tasks: "Blocked tasks",
  goals_completed: "Goals completed",
  tokens_used: "Tokens used",
  delegations: "Requests to colleagues",
} as const;
export type WorkforceMetric = keyof typeof WORKFORCE_METRICS;

export const INTEGRATIONS = {
  product_analytics: "Product analytics (e.g. PostHog, Amplitude, Mixpanel)",
  web_analytics: "Web analytics (e.g. Plausible, Google Analytics)",
  crm: "CRM (e.g. HubSpot, Pipedrive, Salesforce)",
  billing: "Billing (e.g. Stripe, Paddle)",
  support_desk: "Support desk (e.g. Intercom, Zendesk)",
  uptime_monitoring: "Uptime monitoring (e.g. Better Stack, UptimeRobot)",
  ci_cd: "CI/CD and repository (e.g. GitHub Actions)",
  issue_tracker: "Issue tracker (e.g. Linear, Jira, GitHub Issues)",
  accounting: "Accounting (e.g. Xero, QuickBooks)",
  email_marketing: "Email marketing (e.g. Customer.io, Mailchimp)",
  social: "Social analytics (e.g. LinkedIn, X)",
  security_scanner: "Security scanning (e.g. Dependabot, Snyk)",
} as const;
export type IntegrationKey = keyof typeof INTEGRATIONS;

export type MetricSource =
  | { kind: "workforce"; metric: WorkforceMetric }
  | { kind: "integration"; integration: IntegrationKey };

export interface Kpi {
  name: string;
  /** Human target, e.g. "≥ 3 qualified leads / week". Never a fabricated current value. */
  target: string;
  source: MetricSource;
}

export const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export type Weekday = (typeof WEEKDAY_KEYS)[number];

export type JobSchedule =
  | { preset: "daily"; time: string }
  | { preset: "weekdays"; time: string }
  | { preset: "weekly"; day: Weekday; time: string };

export interface JobTemplate {
  name: string;
  schedule: JobSchedule;
  instructions: string;
}

export interface RoleTemplate {
  key: string;
  title: string;
  department: DepartmentKey;
  defaultName: string;
  summary: string;
  mission: string;
  responsibilities: string[];
  playbook: string[];
  kpis: Kpi[];
  jobs: JobTemplate[];
  /** Optional roles are not part of the default templates. */
  optional?: boolean;
  /** Receives a compact, real operations snapshot (usage, coverage gaps) in its instructions. */
  receivesOpsSnapshot?: boolean;
}

export interface Department {
  key: DepartmentKey;
  name: string;
  description?: string;
}

export type ApprovalMode = "founder" | "auto";

export interface CompanyProfile {
  name: string;
  description: string;
  industry: string;
  goals: string[];
  context: string;
  tools: string[];
  /** Default daily token budget per employee (Workforce stops dispatching work past it). */
  dailyTokenBudget: number;
  /** The whole company per day: Workforce starts no new work past it (colleague chats and the writer count). */
  companyDailyTokenBudget: number;
  /** "founder": every plan and proposal waits for the founder. "auto": the Chief of Staff's plan starts right away. */
  approvals: ApprovalMode;
  timezone: string;
}

export interface EmployeeSpec {
  /** Stable key inside the company file (slug). */
  key: string;
  name: string;
  roleKey: string;
  title: string;
  department: DepartmentKey;
  /** Key of the manager, or null when the employee reports to the founder. */
  reportsTo: string | null;
  mission: string;
  responsibilities: string[];
  kpis: Kpi[];
  /** Keys of colleagues this employee may ask for help (directed, send-only). */
  collaborators: string[];
  dailyTokenBudget: number | null;
  jobs: JobTemplate[];
}

export interface CompanyDoc {
  format: "workforce.company";
  version: 1;
  company: CompanyProfile;
  departments: Department[];
  employees: EmployeeSpec[];
}

export interface CompanyTemplate {
  key: string;
  name: string;
  tagline: string;
  industry: string;
  description: string;
  goals: string[];
  departments: DepartmentKey[];
  /** Role keys, in display order; the first one is the coordinator. */
  roles: string[];
}
