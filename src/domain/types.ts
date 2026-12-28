// Workforce's own contracts (MASTER_PLAN §3.2). Not upstream RPC shapes.
import type { Kpi } from "@workforce/company";
export type Id = string;
export type ISODate = string;
export type ProviderMode = "api" | "subscription" | "local" | "unknown";

export interface Employee {
  id: Id;
  runtimeAgentId: string;
  name: string;
  title: string;
  mission: string;
  modelRef?: string;
  managerId?: Id;
  collaboratorIds: Id[];
  toolGrantIds: string[];
  status: "ready" | "provisioning" | "degraded" | "archived";
  statusDetail?: string;
  createdAt: ISODate;
  /** v0.2 company profile; absent for employees hired before company profiles existed. */
  orgKey?: string;
  roleKey?: string;
  department?: string;
  responsibilities: string[];
  kpis: Kpi[];
  dailyTokenBudget?: number;
}

export interface EmployeeProfile { responsibilities: string[]; kpis: Kpi[]; dailyTokenBudget: number | null }

export type Schedule =
  | { kind: "manual" }
  | { kind: "at"; at: ISODate; timezone: string }
  | { kind: "every"; intervalMs: number }
  | { kind: "cron"; expression: string; timezone: string };

export interface Job {
  id: Id;
  employeeId?: Id;
  runtimeAgentId?: string;
  runtimeJobId?: string;
  name: string;
  instructions: string;
  schedule: Schedule;
  enabled: boolean;
  origin: "operator" | "agent" | "unknown";
  nextRunAt?: ISODate;
  lastRunAt?: ISODate;
  lastRunStatus?: string;
  lastRunError?: string;
  managed: boolean;
}

export type RunStatus = "queued" | "running" | "completed" | "failed" | "aborted" | "skipped" | "unknown";
export type Outcome = "delivered" | "blocked" | "no_change" | "unknown";

export interface Run {
  id: string;
  runtimeRunId: string;
  employeeId?: Id;
  runtimeAgentId?: string;
  jobId?: Id;
  jobName?: string;
  sessionKey?: string;
  status: RunStatus;
  outcome: Outcome;
  startedAt?: ISODate;
  finishedAt?: ISODate;
  durationMs?: number;
  summary?: string;
  model?: string;
  error?: { code: string; message: string; retryable: boolean };
  usage?: { inputTokens?: number; outputTokens?: number; estimatedUsd?: number; reportedUsd?: number };
}

export interface ToolActivity {
  name: string;
  arguments?: Record<string, unknown>;
  resultStatus?: string;
  resultText?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "tool" | "other";
  text: string;
  createdAt?: ISODate;
  runId?: string;
  tools?: ToolActivity[];
  fromAgent?: string; // inter-session provenance when the runtime reports it
  notice?: boolean; // written by Workforce, not by the founder (shown as a small notice)
  failed?: boolean; // the runtime could not produce a reply (a notice that says why)
  plain?: { headline: string; points: string[]; ask: string | null }; // the writer's version for the founder
  rewriting?: boolean; // the writer is on it
}

export interface Delegation {
  fromEmployeeId?: Id;
  fromAgentId: string;
  toAgentId: string;
  toEmployeeId?: Id;
  message: string;
  status: string; // status reported by the runtime tool result: ok | forbidden | error | timeout | pending | unknown
  reply?: string;
  runId?: string;
  targetSessionKey?: string;
  observedAt?: ISODate;
}

export interface RuntimeHealth {
  connected: boolean;
  connectionState: string;
  gatewayVersion?: string;
  protocolVersion?: number;
  providerMode: ProviderMode;
  modelReady: boolean | "unknown";
  defaultModel?: string;
  supportedMethods: number;
  scopes: string[];
  lastError?: { code: string; message: string; detailCode?: string; requestId?: string };
  deviceIdPrefix?: string;
  lastCheckedAt: ISODate;
}

export interface EmployeeInput {
  name: string;
  title: string;
  mission: string;
  modelRef?: string;
  managerId?: Id;
  collaboratorIds: Id[];
  toolGrantIds: string[];
  roleKey?: string;
  department?: string;
  responsibilities?: string[];
  dailyTokenBudget?: number | null;
}

export interface JobInput {
  employeeId: Id;
  name: string;
  instructions: string;
  schedule: Schedule;
  enabled: boolean;
}

export type ActivityItem =
  | { kind: "run"; at?: string; run: Run }
  | { kind: "delegation"; at?: string; delegation: Delegation }
  | { kind: "operation"; at: string; op: { kind: string; state: string; entityId: string | null; safeError: string | null } };

/** Computer access (scripts/enable-computer-access.sh), read from the Gateway config and node.list. */
export interface ComputerAccess {
  enabled: boolean;
  nodeName?: string;
  connected: boolean;
  platform?: string;
  detail?: string;
}
