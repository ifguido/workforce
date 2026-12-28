// Product metadata only. OpenClaw stays source of truth for agents, workspaces,
// sessions, transcripts, jobs and run history (MASTER_PLAN §3.3). No secrets,
// no transcripts here; this cache is reconstructible from the runtime + operator input.
import { sqliteTable, text, integer, primaryKey } from "drizzle-orm/sqlite-core";

export const employees = sqliteTable("employees", {
  id: text("id").primaryKey(),
  runtimeAgentId: text("runtime_agent_id").notNull().unique(),
  name: text("name").notNull(),
  title: text("title").notNull(),
  mission: text("mission").notNull(),
  managerId: text("manager_id"),
  status: text("status", { enum: ["ready", "provisioning", "degraded", "archived"] }).notNull(),
  statusDetail: text("status_detail"),
  instructionsHash: text("instructions_hash"),
  mainSessionKey: text("main_session_key"),
  workspace: text("workspace"),
  // Company profile (v0.2): stable key in the company file, role template, department and
  // profile JSON {responsibilities, kpis, dailyTokenBudget}. Null for employees hired before v0.2.
  orgKey: text("org_key"),
  roleKey: text("role_key"),
  department: text("department"),
  profileJson: text("profile_json"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const collaborations = sqliteTable(
  "collaborations",
  {
    fromEmployeeId: text("from_employee_id").notNull(),
    toEmployeeId: text("to_employee_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.fromEmployeeId, t.toEmployeeId] })],
);

// Jobs live in the OpenClaw scheduler; this only maps runtime job → employee/origin.
export const jobLinks = sqliteTable("job_links", {
  runtimeJobId: text("runtime_job_id").primaryKey(),
  employeeId: text("employee_id").notNull(),
  timezone: text("timezone"),
  origin: text("origin", { enum: ["operator", "agent", "unknown"] }).notNull(),
  createdAt: text("created_at").notNull(),
});

export const operations = sqliteTable("operations", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  entityId: text("entity_id"),
  state: text("state", { enum: ["pending", "succeeded", "failed"] }).notNull(),
  runtimeId: text("runtime_id"),
  safeError: text("safe_error"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

// Non-secret receipts for idempotent submissions (chat.send / cron.run).
export const receipts = sqliteTable("receipts", {
  requestId: text("request_id").primaryKey(),
  kind: text("kind").notNull(),
  employeeId: text("employee_id"),
  runtimeRunId: text("runtime_run_id"),
  createdAt: text("created_at").notNull(),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  valueJson: text("value_json").notNull(),
});

export const authSessions = sqliteTable("auth_sessions", {
  id: text("id").primaryKey(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

// ---------- Company and work ledger (v0.2) ----------
// The ledger records work the founder and employees agree on. Every turn still runs in
// OpenClaw: tasks point at the runtime session and runId that did the work.

export const company = sqliteTable("company", {
  id: integer("id").primaryKey(),
  profileJson: text("profile_json").notNull(),
  departmentsJson: text("departments_json").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const goals = sqliteTable("goals", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  detail: text("detail").notNull(),
  origin: text("origin", { enum: ["founder", "proposal"] }).notNull(),
  proposalId: text("proposal_id"),
  coordinatorId: text("coordinator_id").notNull(),
  status: text("status", { enum: ["planning", "awaiting_approval", "active", "reviewing", "paused", "needs_input", "done", "cancelled", "failed"] }).notNull(),
  summary: text("summary"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  completedAt: text("completed_at"),
});

export const tasks = sqliteTable("tasks", {
  id: text("id").primaryKey(),
  goalId: text("goal_id"),
  proposalId: text("proposal_id"),
  kind: text("kind", { enum: ["plan", "work", "review", "triage", "validate"] }).notNull(),
  title: text("title").notNull(),
  detail: text("detail").notNull(),
  assigneeId: text("assignee_id").notNull(),
  requesterId: text("requester_id"),
  status: text("status", { enum: ["proposed", "queued", "running", "done", "blocked", "needs_review", "failed", "cancelled"] }).notNull(),
  dependsOnJson: text("depends_on_json").notNull().default("[]"),
  position: integer("position").notNull().default(0),
  attempts: integer("attempts").notNull().default(0),
  sessionKey: text("session_key"),
  runId: text("run_id"),
  resultSummary: text("result_summary"),
  blockedReason: text("blocked_reason"),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  costUsd: text("cost_usd"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  startedAt: text("started_at"),
  finishedAt: text("finished_at"),
});

export const proposals = sqliteTable("proposals", {
  id: text("id").primaryKey(),
  sourceKey: text("source_key").notNull().unique(),
  authorId: text("author_id").notNull(),
  kind: text("kind", { enum: ["initiative", "feature_request", "issue", "recommendation"] }).notNull(),
  title: text("title").notNull(),
  bodyJson: text("body_json").notNull(),
  targetEmployeeId: text("target_employee_id"),
  status: text("status", { enum: ["triaging", "awaiting_founder", "approved", "rejected", "done", "validated", "delivered"] }).notNull(),
  priority: text("priority"),
  triageJson: text("triage_json"),
  goalId: text("goal_id"),
  sourceSessionKey: text("source_session_key"),
  sourceRunId: text("source_run_id"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const decisions = sqliteTable("decisions", {
  id: text("id").primaryKey(),
  subjectType: text("subject_type", { enum: ["goal", "task", "proposal", "company"] }).notNull(),
  subjectId: text("subject_id").notNull(),
  decision: text("decision").notNull(),
  actor: text("actor").notNull(),
  note: text("note"),
  createdAt: text("created_at").notNull(),
});

export const deliverables = sqliteTable("deliverables", {
  id: text("id").primaryKey(),
  taskId: text("task_id").notNull(),
  goalId: text("goal_id"),
  employeeId: text("employee_id").notNull(),
  title: text("title").notNull(),
  contentMd: text("content_md").notNull(),
  structured: integer("structured", { mode: "boolean" }).notNull(),
  runId: text("run_id"),
  sessionKey: text("session_key"),
  createdAt: text("created_at").notNull(),
});

export const events = sqliteTable("events", {
  id: text("id").primaryKey(),
  at: text("at").notNull(),
  type: text("type").notNull(),
  subjectType: text("subject_type"),
  subjectId: text("subject_id"),
  employeeId: text("employee_id"),
  message: text("message").notNull(),
});

/**
 * The writer's plain-language versions of text the team wrote for each other (colleague
 * messages, what a stuck goal needs). Keyed by a hash of the source, so each text is
 * rewritten once; the source stays in OpenClaw and is shown on demand.
 */
export const rewrites = sqliteTable("rewrites", {
  hash: text("hash").primaryKey(),
  kind: text("kind").notNull(),
  source: text("source").notNull(),
  context: text("context").notNull(),
  status: text("status", { enum: ["pending", "running", "done", "failed"] }).notNull(),
  outputJson: text("output_json"),
  attempts: integer("attempts").notNull().default(0),
  sessionKey: text("session_key"),
  runId: text("run_id"),
  lastError: text("last_error"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});
