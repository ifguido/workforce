import { z } from "zod";

// Inputs must not be able to forge or close the managed instruction block.
const noMarkers = (s: string) => !/<!--|-->|workforce:managed/i.test(s);
const singleLine = (s: string) => !/[\r\n]/.test(s);

export const employeeInputSchema = z.object({
  name: z.string().trim().min(1).max(80).refine(noMarkers, "invalid characters").refine(singleLine, "single line"),
  title: z.string().trim().min(1).max(120).refine(noMarkers, "invalid characters").refine(singleLine, "single line"),
  mission: z.string().trim().min(1).max(8000).refine(noMarkers, "invalid characters"),
  modelRef: z.string().trim().min(1).max(200).optional(),
  managerId: z.string().uuid().optional(),
  collaboratorIds: z.array(z.string().uuid()).max(25).default([]),
  toolGrantIds: z.array(z.enum(["colleagues"])).max(10).default(["colleagues"]),
  roleKey: z.string().min(1).max(60).optional(),
  department: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/).optional(),
  responsibilities: z.array(z.string().trim().min(1).max(200).refine(noMarkers).refine(singleLine)).max(12).optional(),
  dailyTokenBudget: z.number().int().min(1_000).max(50_000_000).nullable().optional(),
});
export const employeePatchSchema = employeeInputSchema.partial();

const timezone = z.string().min(1).max(64).refine((tz) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, "unknown IANA timezone");

export const scheduleSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("at"), at: z.string().datetime({ offset: true }), timezone }),
  z.object({ kind: z.literal("every"), intervalMs: z.number().int().positive() }),
  z.object({
    kind: z.literal("cron"),
    // 5-field cron only; validated further by the Gateway.
    expression: z.string().trim().regex(/^(\S+\s+){4}\S+$/, "use a 5-field cron expression"),
    timezone,
  }),
]);

export const jobInputSchema = z.object({
  employeeId: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  instructions: z.string().trim().min(1).max(8000),
  schedule: scheduleSchema,
  enabled: z.boolean().default(true),
});
export const jobPatchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  instructions: z.string().trim().min(1).max(8000).optional(),
  schedule: scheduleSchema.optional(),
  enabled: z.boolean().optional(),
});

export const chatSendSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1)
    .max(16000)
    // Slash commands are Gateway control commands (some require operator.admin); not exposed in T0.
    .refine((t) => !t.startsWith("/"), "slash commands are not supported"),
  requestId: z.string().uuid(),
});
export const abortSchema = z.object({ runId: z.string().min(1).max(256).optional() });
export const runJobSchema = z.object({ requestId: z.string().uuid() });
