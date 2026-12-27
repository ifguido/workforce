"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { companyFromTemplate, emptyProfile, orgIssues, parseCompanyDoc, serializeCompanyDoc, slugKey, type CompanyDoc } from "@workforce/company";
import { CompanyProfileForm, OrgBuilder, TemplatePicker } from "@workforce/company/ui";

const KEY = "workforce.builder.v1";

function load(): { doc: CompanyDoc | null; template?: string } {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { doc: null };
    const v = JSON.parse(raw) as { doc: unknown; template?: string };
    const p = parseCompanyDoc(v.doc);
    return p.ok ? { doc: p.doc, template: v.template } : { doc: null };
  } catch { return { doc: null }; }
}

export function Builder() {
  const [doc, setDoc] = useState<CompanyDoc | null>(null);
  const [template, setTemplate] = useState<string | undefined>();
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<"org" | "profile">("org");
  const [downloaded, setDownloaded] = useState(false);

  // Everything stays in this browser (localStorage); nothing is uploaded.
  useEffect(() => {
    const s = load();
    queueMicrotask(() => { setDoc(s.doc); setTemplate(s.template); setLoaded(true); });
  }, []);
  useEffect(() => { if (loaded) localStorage.setItem(KEY, JSON.stringify({ doc, template })); }, [doc, template, loaded]);

  const tz = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" : "UTC";
  const pick = (key: string) => {
    setTemplate(key);
    const profile = doc?.company ?? emptyProfile(tz);
    const typed = Object.fromEntries(Object.entries(profile).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : v !== "")));
    setDoc(companyFromTemplate(key, { ...typed, timezone: profile.timezone || tz }));
  };
  const issues = doc ? orgIssues(doc) : [];
  const download = () => {
    if (!doc) return;
    const blob = new Blob([serializeCompanyDoc(doc)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${slugKey(doc.company.name || "my-company", [])}.workforce.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    setDownloaded(true);
  };

  if (!loaded) return <main className="min-h-[60vh]" />;

  if (!doc) {
    return (
      <main className="mx-auto max-w-[960px] px-5 py-16">
        <h1 className="text-4xl font-semibold tracking-tight">Start with a team</h1>
        <p className="mt-3 max-w-2xl text-muted">Pick the template closest to your business. Every role comes with a mission, a playbook, KPIs with a named data source and sensible colleagues. You will change everything next.</p>
        <div className="mt-10"><TemplatePicker value={template} onPick={pick} /></div>
        <p className="mt-6 text-xs text-faint">Your design is saved in this browser only. Nothing is sent to any server.</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-[1400px] px-5 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{doc.company.name || "Your company"}</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-muted">Hire, remove and move people. Click anyone to edit their mission, KPIs, colleagues and recurring jobs. Saved in this browser only.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => { if (confirm("Start over with a new template? Your current design in this browser will be replaced.")) { setDoc(null); setTemplate(undefined); } }} className="inline-flex h-9 items-center rounded-full border border-line px-4 text-sm hover:bg-surface">Change template</button>
          <button onClick={download} disabled={issues.length > 0} className="inline-flex h-9 items-center rounded-full bg-fg px-4 text-sm font-medium text-bg hover:opacity-90 disabled:opacity-40">Download company file</button>
        </div>
      </div>

      {downloaded && (
        <div role="status" className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-fg bg-surface p-4 text-sm">
          <span className="font-medium">Saved.</span>
          <span className="text-muted">Install Workforce, then choose <b className="text-fg">Import company file</b> when it asks for a starting team.</span>
          <Link href="/download/" className="ml-auto inline-flex h-9 items-center rounded-full bg-fg px-4 font-medium text-bg">Install Workforce</Link>
        </div>
      )}

      <div className="mt-6 mb-4 flex rounded-full border border-line p-0.5 text-sm w-fit" role="tablist">
        {([["org", "People"], ["profile", "Company profile"]] as const).map(([v, l]) => (
          <button key={v} role="tab" aria-selected={tab === v} onClick={() => setTab(v)} className={`rounded-full px-4 py-1.5 ${tab === v ? "bg-fg text-bg" : "text-muted hover:text-fg"}`}>{l}</button>
        ))}
      </div>
      {tab === "org" ? <OrgBuilder doc={doc} onChange={setDoc} /> : (
        <div className="max-w-3xl rounded-2xl border border-line bg-surface p-6"><CompanyProfileForm profile={doc.company} onChange={(company) => setDoc({ ...doc, company })} /></div>
      )}
    </main>
  );
}
