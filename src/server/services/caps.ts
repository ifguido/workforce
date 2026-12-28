// Work guardrails (EXECUTION_PLAN D6). Kept in their own module so any service can read them.
export const CAPS = { tasksPerGoal: 12, planTasks: 6, attempts: 3, proposalsPerRun: 2, runningGlobal: 2, taskTimeoutMs: 12 * 60_000,
  /** AI turns running at once on the Gateway, chats between colleagues included (agents.defaults.maxConcurrent). */
  gatewayConcurrent: 3 } as const;
