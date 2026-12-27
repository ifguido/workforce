"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { companyFromTemplate, emptyProfile, orgIssues, parseCompanyDoc, type CompanyDoc, type CompanyProfile } from "@workforce/company";
import { CompanyProfileForm, OrgBuilder, TemplatePicker } from "@workforce/company/ui";
import { apiFetch, ApiError, usePoll } from "./client-api";
import { Button, ErrorNote, cx } from "./ui";
import { Logo } from "./shell/brand";
import { ProviderSetup } from "./provider-setup";
import { ApplyPanel } from "./company-editor";
import type { RuntimeHealth } from "@/domain/types";

const STEPS = ["Company", "Team", "Org chart", "AI", "Create"] as const;
interface ApplyPlan { profileChanged: boolean; create: Array<{ key: string; name: string; title: string; jobs: number }>; update: Array<{ key: string; name: string; changes: string[] }>; archive: Array<{ id: string; name: string; title: string }>; unchanged: number; total: number }

export function Onboarding({ timezone }: { timezone: string }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [profile, setProfile] = useState<CompanyProfile>(() => ({ ...emptyProfile(timezone) }));
  const [template, setTemplate] = useState<string | undefined>();
  const [doc, setDoc] = useState<CompanyDoc | null>(null);
  const [plan, setPlan] = useState<ApplyPlan | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [importErr, setImportErr] = useState<string | null>(null);
  const health = usePoll<{ runtime: RuntimeHealth }>("/api/health", 5000);
  const ready = health.data?.runtime.modelReady === true;

  // A company file imported earlier (e.g. from the website builder) is offered as the start.
  useEffect(() => {
    apiFetch<{ doc: CompanyDoc; isDraft: boolean }>("/api/company/org").then((s) => {
      if (s.isDraft && s.doc.employees.length) { setDoc(s.doc); setProfile(s.doc.company); setTemplate("imported"); }
    }, () => undefined);
  }, []);

  const pick = (key: string) => {
    setTemplate(key);
    // What the founder typed wins; empty fields keep the template's suggestions.
    const typed = Object.fromEntries(Object.entries(profile).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : v !== ""))) as Partial<CompanyProfile>;
    const d = companyFromTemplate(key, typed);
    setDoc(d);
    setProfile(d.company);
  };
  const importFile = async (f: File) => {
    setImportErr(null);
    try {
      const parsed = parseCompanyDoc(JSON.parse(await f.text()));
      if (!parsed.ok) { setImportErr(parsed.errors.slice(0, 3).join("; ")); return; }
      const merged = { ...parsed.doc, company: { ...parsed.doc.company, timezone: parsed.doc.company.timezone || timezone } };
      setDoc(merged); setProfile(merged.company); setTemplate("imported"); setStep(2);
    } catch (e) { setImportErr(e instanceof Error ? e.message : String(e)); }
  };
  const toCreate = async () => {
    if (!doc) return;
    setError(null);
    try {
      const r = await apiFetch<{ plan: ApplyPlan }>("/api/company/org", { method: "PUT", body: { doc: { ...doc, company: profile } } });
      setPlan(r.plan); setStep(4);
    } catch (e) { setError(e as ApiError); }
  };

  const canNext = step === 0 ? profile.name.trim().length > 0 : step === 1 ? Boolean(doc) : step === 2 ? Boolean(doc && doc.employees.length && orgIssues(doc).length === 0) : true;
  const next = () => {
    if (doc && step <= 1) setDoc({ ...doc, company: profile });
    if (step === 3) { void toCreate(); return; }
    setStep(step + 1);
  };

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-line bg-bg/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] items-center gap-4 px-4 py-3 md:px-8">
          <span className="flex items-center gap-2 font-semibold"><Logo />Workforce</span>
          <ol className="scroll-thin ml-auto flex items-center gap-1 overflow-x-auto text-xs">
            {STEPS.map((s, i) => (
              <li key={s}>
                <button disabled={i > step} onClick={() => i < step && setStep(i)}
                  className={cx("flex items-center gap-1.5 rounded-full px-2.5 py-1 whitespace-nowrap", i === step ? "bg-fg text-bg" : i < step ? "text-fg hover:bg-raised" : "text-faint")}>
                  <span className="tabular-nums">{i + 1}</span>{s}
                </button>
              </li>
            ))}
          </ol>
        </div>
      </header>

      <main className={cx("mx-auto px-4 py-10 md:px-8", step === 2 ? "max-w-[1400px]" : "max-w-[860px]")}>
        {step === 0 && (
          <>
            <h1 className="text-3xl font-semibold tracking-tight">Create your company</h1>
            <p className="mt-2 text-muted">You are the founder and CEO. Your AI employees will read this to understand what the company does and where it is going.</p>
            <div className="mt-8 rounded-2xl border border-line bg-surface p-6"><CompanyProfileForm profile={profile} onChange={setProfile} /></div>
          </>
        )}
        {step === 1 && (
          <>
            <h1 className="text-3xl font-semibold tracking-tight">Pick a starting team</h1>
            <p className="mt-2 text-muted">Every role comes with a mission, a way of working, KPIs that say where their data comes from, and sensible colleagues. You will adjust everything next.</p>
            <div className="mt-8"><TemplatePicker value={template} onPick={pick} /></div>
            <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-line p-4 text-sm">
              <span className="text-muted">Designed your company on the website?</span>
              <label className="inline-flex h-9 cursor-pointer items-center rounded-full border border-line px-4 hover:bg-raised">
                Import company file
                <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importFile(f); }} />
              </label>
              {template === "imported" && <span className="text-ok">Imported {doc?.employees.length} people</span>}
              {importErr && <span className="text-err">{importErr}</span>}
            </div>
          </>
        )}
        {step === 2 && doc && (
          <>
            <h1 className="text-3xl font-semibold tracking-tight">Shape your org chart</h1>
            <p className="mt-2 mb-6 max-w-3xl text-muted">Hire, remove and move people. Each department works as a team with a lead; the Chief of Staff coordinates everyone and brings you the decisions. Use &ldquo;Who can ask whom&rdquo; for advice across areas.</p>
            <OrgBuilder doc={doc} onChange={setDoc} />
          </>
        )}
        {step === 3 && (
          <>
            <h1 className="text-3xl font-semibold tracking-tight">Connect your AI</h1>
            <p className="mt-2 text-muted">Your employees think with a model you choose and pay for directly. {ready ? "A model is already set up on this computer, so you can continue." : "Add an API key to continue."}</p>
            <div className="mt-8 rounded-2xl border border-line bg-surface p-6"><ProviderSetup /></div>
          </>
        )}
        {step === 4 && plan && (
          <>
            <h1 className="text-3xl font-semibold tracking-tight">Create {profile.name || "your company"}</h1>
            <p className="mt-2 mb-8 text-muted">Each person becomes a persistent OpenClaw agent on this computer, with their own workspace, instructions and only the permissions you allowed. Recurring jobs are scheduled in your time zone ({profile.timezone}).</p>
            <ApplyPanel plan={plan} cta={`Hire ${plan.create.length} ${plan.create.length === 1 ? "employee" : "employees"}`} onApplied={() => { router.replace("/"); router.refresh(); }} />
          </>
        )}
        <div className="mt-3"><ErrorNote error={error} /></div>
        {step < 4 && (
          <div className="mt-8 flex items-center gap-3">
            {step > 0 && <Button variant="ghost" onClick={() => setStep(step - 1)}>Back</Button>}
            <Button variant="primary" disabled={!canNext || (step === 3 && !ready)} onClick={next}>{step === 3 ? "Review and create" : "Continue"}</Button>
            {step === 3 && !ready && <span className="text-xs text-muted">Waiting for a usable model…</span>}
          </div>
        )}
      </main>
    </div>
  );
}
