// Human schedule presets → Workforce Schedule. The UI never asks for cron syntax.
import { z } from "zod";
import type { Schedule } from "./types";

export const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const presetSchema = z.discriminatedUnion("preset", [
  z.object({ preset: z.literal("daily"), time: hhmm, timezone: z.string() }),
  z.object({ preset: z.literal("weekdays"), time: hhmm, timezone: z.string() }),
  z.object({ preset: z.literal("weekly"), day: z.enum(WEEKDAYS), time: hhmm, timezone: z.string() }),
  z.object({ preset: z.literal("hourly"), everyHours: z.number().int().min(1).max(24) }),
  z.object({ preset: z.literal("once"), at: z.string().datetime({ offset: true }), timezone: z.string() }),
]);
export type Preset = z.infer<typeof presetSchema>;

export function presetToSchedule(p: Preset): Schedule {
  if (p.preset === "hourly") return { kind: "every", intervalMs: p.everyHours * 3_600_000 };
  if (p.preset === "once") return { kind: "at", at: p.at, timezone: p.timezone };
  const [h, m] = p.time.split(":").map(Number);
  if (p.preset === "daily") return { kind: "cron", expression: `${m} ${h} * * *`, timezone: p.timezone };
  if (p.preset === "weekdays") return { kind: "cron", expression: `${m} ${h} * * 1-5`, timezone: p.timezone };
  return { kind: "cron", expression: `${m} ${h} * * ${WEEKDAYS.indexOf(p.day)}`, timezone: p.timezone };
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const pad = (n: number) => String(n).padStart(2, "0");

/** Best-effort inverse used to prefill the edit form; null → show the raw schedule read-only. */
export function scheduleToPreset(s: Schedule): Preset | null {
  if (s.kind === "every" && s.intervalMs % 3_600_000 === 0 && s.intervalMs <= 24 * 3_600_000) return { preset: "hourly", everyHours: s.intervalMs / 3_600_000 };
  if (s.kind === "at") return { preset: "once", at: s.at, timezone: s.timezone };
  if (s.kind !== "cron") return null;
  const m = /^(\d{1,2}) (\d{1,2}) \* \* (\*|1-5|[0-6])$/.exec(s.expression.trim());
  if (!m) return null;
  const time = `${pad(Number(m[2]))}:${pad(Number(m[1]))}`;
  if (m[3] === "*") return { preset: "daily", time, timezone: s.timezone };
  if (m[3] === "1-5") return { preset: "weekdays", time, timezone: s.timezone };
  return { preset: "weekly", day: WEEKDAYS[Number(m[3])], time, timezone: s.timezone };
}

export function describeSchedule(s: Schedule): string {
  const p = scheduleToPreset(s);
  if (!p) {
    if (s.kind === "every") return `Every ${Math.round(s.intervalMs / 60000)} min`;
    if (s.kind === "cron") return `Custom (${s.expression}, ${s.timezone})`;
    return "Manual";
  }
  switch (p.preset) {
    case "daily": return `Every day at ${p.time} (${p.timezone})`;
    case "weekdays": return `Weekdays at ${p.time} (${p.timezone})`;
    case "weekly": return `Every ${DAY_NAMES[WEEKDAYS.indexOf(p.day)]} at ${p.time} (${p.timezone})`;
    case "hourly": return p.everyHours === 1 ? "Every hour" : `Every ${p.everyHours} hours`;
    case "once": return `Once on ${new Date(p.at).toLocaleString("en-GB", { timeZone: p.timezone, dateStyle: "medium", timeStyle: "short" })} (${p.timezone})`;
  }
}
