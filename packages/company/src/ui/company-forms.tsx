"use client";
import type { ReactNode } from "react";
import type { CompanyProfile } from "../types";
import { TEMPLATES } from "../templates";
import { roleByKey } from "../roles";

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");
const inputCls = "w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm placeholder:text-faint focus:border-muted focus:outline-none";
const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ");

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

/** Company profile: what every employee is told about the company. */
export function CompanyProfileForm({ profile, onChange, compact }: { profile: CompanyProfile; onChange: (p: CompanyProfile) => void; compact?: boolean }) {
  const set = (patch: Partial<CompanyProfile>) => onChange({ ...profile, ...patch });
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Row label="Company name"><input className={inputCls} value={profile.name} maxLength={80} placeholder="Acme" onChange={(e) => set({ name: oneLine(e.target.value) })} /></Row>
        <Row label="Industry"><input className={inputCls} value={profile.industry} maxLength={80} placeholder="B2B SaaS" onChange={(e) => set({ industry: oneLine(e.target.value) })} /></Row>
      </div>
      <Row label="What the company does" hint="One or two sentences. Every employee reads this.">
        <textarea className={inputCls} rows={2} maxLength={600} value={profile.description} placeholder="We help small online stores understand their sales." onChange={(e) => set({ description: e.target.value })} />
      </Row>
      <Row label="Goals" hint="One per line. The Chief of Staff plans against these.">
        <textarea className={inputCls} rows={3} value={profile.goals.join("\n")} placeholder={"Reach 100 paying customers\nCut trial drop-off"}
          onChange={(e) => set({ goals: e.target.value.split("\n").slice(0, 12).map((s) => s.slice(0, 200)) })}
          onBlur={() => set({ goals: profile.goals.map((g) => g.trim()).filter(Boolean) })} />
      </Row>
      {!compact && (
        <>
          <Row label="Context" hint="Stage, pricing, customers, constraints. Facts only: employees treat this as true.">
            <textarea className={inputCls} rows={3} maxLength={2000} value={profile.context} onChange={(e) => set({ context: e.target.value })} />
          </Row>
          <Row label="Tools you use" hint="Comma separated, e.g. Stripe, HubSpot, GitHub. Mentioning a tool does not connect it.">
            <input className={inputCls} value={profile.tools.join(", ")} onChange={(e) => set({ tools: e.target.value.split(",").map((s) => s.trimStart()).slice(0, 12) })}
              onBlur={() => set({ tools: profile.tools.map((s) => s.trim()).filter(Boolean) })} />
          </Row>
        </>
      )}
      <fieldset className="grid gap-2 text-sm">
        <legend className="mb-1.5 font-medium">Who approves plans</legend>
        {([["founder", "I approve every plan and proposal", "Nothing starts until you say so. Recommended while you get to know your team."], ["auto", "The Chief of Staff starts right away", "Plans for your goals run immediately; proposals from employees still wait for you."]] as const).map(([v, title, hint]) => (
          <label key={v} className={cx("flex cursor-pointer gap-3 rounded-xl border p-3", profile.approvals === v ? "border-fg" : "border-line")}>
            <input type="radio" name="approvals" className="mt-1 accent-current" checked={profile.approvals === v} onChange={() => set({ approvals: v })} />
            <span><span className="block font-medium">{title}</span><span className="block text-xs text-muted">{hint}</span></span>
          </label>
        ))}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Row label="Daily token budget per employee" hint="Work pauses for the day when an employee reaches it.">
          <input className={inputCls} type="number" min={10000} max={10000000} step={10000} value={profile.dailyTokenBudget}
            onChange={(e) => set({ dailyTokenBudget: Math.max(10000, Math.min(10_000_000, Number(e.target.value) || 10000)) })} />
        </Row>
        <Row label="Daily token budget for the whole company" hint="No new work starts past it until tomorrow. Chats between colleagues count.">
          <input className={inputCls} type="number" min={10000} max={100000000} step={50000} value={profile.companyDailyTokenBudget}
            onChange={(e) => set({ companyDailyTokenBudget: Math.max(10000, Math.min(100_000_000, Number(e.target.value) || 10000)) })} />
        </Row>
        <Row label="Time zone" hint="Used for recurring jobs.">
          <input className={inputCls} value={profile.timezone} maxLength={64} onChange={(e) => set({ timezone: oneLine(e.target.value).trim() })} />
        </Row>
      </div>
    </div>
  );
}

/** Template cards. */
export function TemplatePicker({ value, onPick }: { value?: string; onPick: (key: string) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {TEMPLATES.map((t) => (
        <button key={t.key} type="button" onClick={() => onPick(t.key)} aria-pressed={value === t.key}
          className={cx("grid gap-2 rounded-2xl border bg-surface p-4 text-left transition-colors", value === t.key ? "border-fg" : "border-line hover:border-muted")}>
          <span className="flex items-baseline justify-between gap-2">
            <span className="font-semibold">{t.name}</span>
            <span className="text-xs text-muted tabular-nums">{t.roles.length} {t.roles.length === 1 ? "person" : "people"}</span>
          </span>
          <span className="text-sm text-muted">{t.tagline}</span>
          <span className="flex flex-wrap gap-1">
            {t.roles.slice(0, 8).map((r) => <span key={r} className="rounded-full bg-raised px-2 py-0.5 text-[11px]">{roleByKey(r)?.title ?? r}</span>)}
            {t.roles.length > 8 && <span className="rounded-full px-2 py-0.5 text-[11px] text-muted">+{t.roles.length - 8}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}
