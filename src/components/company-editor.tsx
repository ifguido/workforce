"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { orgIssues, parseCompanyDoc, type CompanyDoc } from "@workforce/company";
import { CompanyProfileForm, OrgBuilder, type LiveStatus } from "@workforce/company/ui";
import { apiFetch, ApiError, usePoll } from "./client-api";
import { Button, ErrorNote, PageHeader, cx } from "./ui";
import type { NavState } from "@/server/services/nav";

interface ApplyPlan { profileChanged: boolean; create: Array<{ key: string; name: string; title: string; jobs: number }>; update: Array<{ key: string; name: string; changes: string[] }>; archive: Array<{ id: string; name: string; title: string }>; unchanged: number; total: number }
interface ApplyProgress { id: string; state: "running" | "succeeded" | "failed"; step: string; done: number; total: number; log: string[]; error?: string }
type OrgState = { doc: CompanyDoc; isDraft: boolean; plan: ApplyPlan | null; apply: ApplyProgress | null };

export const pendingChanges = (p: ApplyPlan | null) => (p ? p.create.length + p.update.length + p.archive.length + (p.profileChanged ? 1 : 0) : 0);

/** Applies a document to the runtime and reports progress until it settles. */
export function ApplyPanel({ plan, onApplied, archiveDefault = false, cta = "Apply to my company" }: { plan: ApplyPlan; onApplied: () => void; archiveDefault?: boolean; cta?: string }) {
  const [archive, setArchive] = useState(archiveDefault);
  const [progress, setProgress] = useState<ApplyProgress | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);
  const poll = () => {
    timer.current = setInterval(async () => {
      try {
        const r = await apiFetch<{ apply: ApplyProgress | null }>("/api/company/org/apply");
        setProgress(r.apply);
        if (r.apply && r.apply.state !== "running") { if (timer.current) clearInterval(timer.current); if (r.apply.state === "succeeded") onApplied(); }
      } catch (e) { setError(e as ApiError); }
    }, 1000);
  };
  const start = async () => {
    setError(null);
    try {
      const r = await apiFetch<{ apply: ApplyProgress }>("/api/company/org/apply", { method: "POST", body: { archiveRemoved: archive } });
      setProgress(r.apply); poll();
    } catch (e) { setError(e as ApiError); }
  };
  const running = progress?.state === "running";
  return (
    <div className="grid gap-4 rounded-2xl border border-line bg-surface p-5">
      <div className="grid gap-3 text-sm sm:grid-cols-3">
        <div><div className="text-xs text-faint">New hires</div><div className="text-xl font-semibold tabular-nums">{plan.create.length}</div>
          {plan.create.length > 0 && <div className="mt-1 text-xs text-muted">{plan.create.map((c) => c.name).join(", ")}</div>}</div>
        <div><div className="text-xs text-faint">Updated</div><div className="text-xl font-semibold tabular-nums">{plan.update.length + (plan.profileChanged ? 1 : 0)}</div>
          {(plan.update.length > 0 || plan.profileChanged) && <div className="mt-1 text-xs text-muted">{[...(plan.profileChanged ? ["company profile"] : []), ...plan.update.map((u) => `${u.name} (${u.changes.join(", ")})`)].join("; ")}</div>}</div>
        <div><div className="text-xs text-faint">Removed from the chart</div><div className="text-xl font-semibold tabular-nums">{plan.archive.length}</div>
          {plan.archive.length > 0 && <div className="mt-1 text-xs text-muted">{plan.archive.map((a) => a.name).join(", ")}</div>}</div>
      </div>
      {plan.archive.length > 0 && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 accent-current" checked={archive} onChange={(e) => setArchive(e.target.checked)} />
          <span>Archive the people removed from the chart. <span className="text-muted">Their jobs pause and colleagues lose access; their OpenClaw workspace and history are kept.</span></span>
        </label>
      )}
      <p className="text-xs text-muted">Each new hire becomes a real OpenClaw agent with its own workspace, instructions and permissions. This takes a few seconds per person.</p>
      {progress && (
        <div className="grid gap-2" role="status" aria-live="polite">
          <div className="h-1.5 overflow-hidden rounded-full bg-raised"><div className={cx("h-full rounded-full transition-[width]", progress.state === "failed" ? "bg-err" : "bg-fg")} style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 5}%` }} /></div>
          <div className="text-sm">{progress.state === "succeeded" ? "Done. Your company is live." : progress.state === "failed" ? <span className="text-err">Stopped: {progress.error}</span> : progress.step}</div>
        </div>
      )}
      <ErrorNote error={error} />
      <div><Button variant="primary" disabled={running || progress?.state === "succeeded"} onClick={() => void start()}>{running ? "Applying…" : progress?.state === "failed" ? "Try again" : cta}</Button></div>
    </div>
  );
}

export function CompanyEditor() {
  const router = useRouter();
  const [state, setState] = useState<OrgState | null>(null);
  const [doc, setDoc] = useState<CompanyDoc | null>(null);
  const [tab, setTab] = useState<"org" | "profile">("org");
  const [saveError, setSaveError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [importErr, setImportErr] = useState<string | null>(null);
  const nav = usePoll<NavState>("/api/nav", 5000);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = async () => {
    const s = await apiFetch<OrgState>("/api/company/org");
    setState(s); setDoc(s.doc);
  };
  useEffect(() => {
    apiFetch<OrgState>("/api/company/org").then((s) => { setState(s); setDoc(s.doc); }, (e) => setSaveError(e as ApiError));
  }, []);

  const change = (next: CompanyDoc) => {
    setDoc(next);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (orgIssues(next).length) return; // keep editing locally until the chart is valid again
    saveTimer.current = setTimeout(async () => {
      setSaving(true);
      try {
        const r = await apiFetch<{ doc: CompanyDoc; isDraft: boolean; plan: ApplyPlan }>("/api/company/org", { method: "PUT", body: { doc: next } });
        setState((s) => (s ? { ...s, isDraft: true, plan: r.plan } : s)); setSaveError(null);
      } catch (e) { setSaveError(e as ApiError); } finally { setSaving(false); }
    }, 600);
  };

  if (!doc || !state) return <><PageHeader title="Company" /><ErrorNote error={saveError} />{!saveError && <p className="text-sm text-muted">Loading…</p>}</>;
  const status: Record<string, LiveStatus> = {};
  const hrefs: Record<string, string> = {};
  for (const e of nav.data?.employees ?? []) {
    status[e.orgKey] = e.working ? { label: "working", tone: "warn" } : e.status === "ready" ? { label: "ready", tone: "ok" } : { label: e.status, tone: e.status === "provisioning" ? "warn" : "err" };
    hrefs[e.orgKey] = `/employees/${e.id}`;
  }
  const changes = pendingChanges(state.plan);
  const issues = orgIssues(doc);

  return (
    <>
      <PageHeader title={doc.company.name || "Company"} subtitle="Design the team: who exists, who reports to whom, who can ask whom for help, and how each role is measured. Changes stay a draft until you apply them."
        actions={
          <>
            <a href="/api/company/export" className="inline-flex h-9 items-center rounded-full border border-line px-4 text-sm hover:bg-raised">Export</a>
            <label className="inline-flex h-9 cursor-pointer items-center rounded-full border border-line px-4 text-sm hover:bg-raised">
              Import
              <input type="file" accept="application/json,.json" className="sr-only" onChange={async (e) => {
                const f = e.target.files?.[0]; e.target.value = "";
                if (!f) return;
                setImportErr(null);
                try {
                  const parsed = parseCompanyDoc(JSON.parse(await f.text()));
                  if (!parsed.ok) { setImportErr(parsed.errors.slice(0, 3).join("; ")); return; }
                  await apiFetch("/api/company/import", { method: "POST", body: { doc: parsed.doc } });
                  await load();
                } catch (x) { setImportErr(x instanceof Error ? x.message : String(x)); }
              }} />
            </label>
            {state.isDraft && <Button variant="ghost" onClick={async () => { await apiFetch("/api/company/org", { method: "DELETE" }); setReviewing(false); await load(); }}>Discard draft</Button>}
            <Button variant="primary" disabled={!state.isDraft || changes === 0 || issues.length > 0} onClick={() => setReviewing(!reviewing)}>
              {changes ? `Review ${changes} ${changes === 1 ? "change" : "changes"}` : "No changes"}
            </Button>
          </>
        } />
      {importErr && <p role="alert" className="mb-4 text-sm text-err">Import failed: {importErr}</p>}
      <ErrorNote error={saveError} />
      {reviewing && state.plan && (
        <div className="mb-6"><ApplyPanel plan={state.plan} onApplied={() => { setReviewing(false); void load(); router.refresh(); }} /></div>
      )}
      <div className="mb-4 flex items-center gap-3">
        <div role="tablist" className="flex rounded-full border border-line p-0.5 text-sm">
          {([["org", "People"], ["profile", "Company profile"]] as const).map(([v, l]) => (
            <button key={v} role="tab" aria-selected={tab === v} onClick={() => setTab(v)} className={cx("rounded-full px-4 py-1.5", tab === v ? "bg-fg text-bg" : "text-muted hover:text-fg")}>{l}</button>
          ))}
        </div>
        <span className="text-xs text-faint">{saving ? "Saving draft…" : state.isDraft ? "Draft saved" : "Matches your live company"}</span>
      </div>
      {tab === "org" && <OrgBuilder doc={doc} onChange={change} status={status} hrefFor={(k) => hrefs[k]} />}
      {tab === "profile" && (
        <div className="max-w-3xl rounded-2xl border border-line bg-surface p-6">
          <CompanyProfileForm profile={doc.company} onChange={(company) => change({ ...doc, company })} />
          <p className="mt-4 text-xs text-muted">Every employee&apos;s instructions include this profile. It is updated when you apply.</p>
        </div>
      )}
    </>
  );
}
