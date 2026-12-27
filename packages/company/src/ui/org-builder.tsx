"use client";
// The org chart builder, shared by the public site (exports a company file) and the app
// (edits a draft that is applied to real OpenClaw agents). It only edits the document.
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import type { CompanyDoc, EmployeeSpec, JobTemplate, Kpi, MetricSource, Weekday } from "../types";
import { INTEGRATIONS, WEEKDAY_KEYS, WORKFORCE_METRICS } from "../types";
import { DEPARTMENTS, ROLES, roleByKey } from "../roles";
import { LIMITS, coordinatorOf, orgTree, type OrgNode } from "../org";
import { orgIssues } from "../schema";
import { addDepartment, addEmployee, invalidManagers, removeEmployee, reparent, resetCollaboration, setCollaboration, updateEmployee } from "../ops";

export type Tone = "ok" | "warn" | "err" | "muted";
export interface LiveStatus { label: string; tone: Tone }

export interface OrgBuilderProps {
  doc: CompanyDoc;
  onChange: (doc: CompanyDoc) => void;
  /** Live state per employee key, shown on the cards (app only). */
  status?: Record<string, LiveStatus>;
  /** Link to an employee's page (app only). */
  hrefFor?: (key: string) => string | undefined;
  readOnly?: boolean;
}

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");
const toneText: Record<Tone, string> = { ok: "text-ok", warn: "text-warn", err: "text-err", muted: "text-faint" };
const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ");
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
const inputCls = "w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm placeholder:text-faint focus:border-muted focus:outline-none disabled:opacity-60";
const btn = "inline-flex h-8 items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40";
const btnSecondary = cx(btn, "border-line bg-surface hover:bg-raised");
const btnPrimary = cx(btn, "border-fg bg-fg text-bg hover:opacity-90");
const btnGhost = cx(btn, "border-transparent text-muted hover:bg-raised hover:text-fg");

type View = "chart" | "departments" | "collaboration";
type Panel = { kind: "employee"; key: string } | { kind: "hire"; managerKey: string | null; department?: string } | { kind: "none" };

export function OrgBuilder({ doc, onChange, status, hrefFor, readOnly }: OrgBuilderProps) {
  const [view, setView] = useState<View>("chart");
  const [panel, setPanel] = useState<Panel>({ kind: "none" });
  const [error, setError] = useState<string | null>(null);
  const issues = useMemo(() => orgIssues(doc), [doc]);
  const coordinator = coordinatorOf(doc.employees);
  const full = doc.employees.length >= LIMITS.maxEmployees;

  const apply = (f: () => CompanyDoc) => {
    try { setError(null); onChange(f()); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const hire = (roleKey: string, managerKey: string | null, department?: string) => {
    try {
      setError(null);
      const r = addEmployee(doc, roleKey, managerKey, { department });
      onChange(r.doc);
      setPanel({ kind: "employee", key: r.key });
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const selected = panel.kind === "employee" ? doc.employees.find((e) => e.key === panel.key) : undefined;
  const sideOpen = panel.kind === "hire" || Boolean(selected);

  return (
    <div className={cx("grid gap-4", sideOpen && "lg:grid-cols-[minmax(0,1fr)_360px]")}>
      <div className="min-w-0 rounded-2xl border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div role="tablist" aria-label="Org view" className="flex rounded-full border border-line bg-bg p-0.5 text-xs">
            {([["chart", "Org chart"], ["departments", "Departments"], ["collaboration", "Who can ask whom"]] as const).map(([v, label]) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
                className={cx("rounded-full px-3 py-1.5 font-medium", view === v ? "bg-fg text-bg" : "text-muted hover:text-fg")}>{label}</button>
            ))}
          </div>
          <div className="flex items-center gap-2 text-xs text-muted">
            <span className="tabular-nums">{doc.employees.length} / {LIMITS.maxEmployees} employees</span>
            {!readOnly && <button className={btnPrimary} disabled={full} onClick={() => setPanel({ kind: "hire", managerKey: coordinator?.key ?? null })}>+ Hire</button>}
          </div>
        </div>
        {error && <p role="alert" className="border-b border-line px-4 py-2 text-sm text-err">{error}</p>}
        <div className="p-4">
          {view === "chart" && (
            <OrgChart doc={doc} selectedKey={selected?.key} status={status} readOnly={readOnly}
              onSelect={(key) => setPanel({ kind: "employee", key })}
              onAddReport={(managerKey) => setPanel({ kind: "hire", managerKey })}
              onReparent={(key, managerKey) => apply(() => reparent(doc, key, managerKey))} />
          )}
          {view === "departments" && (
            <DepartmentsView doc={doc} status={status} readOnly={readOnly} selectedKey={selected?.key}
              onSelect={(key) => setPanel({ kind: "employee", key })}
              onHire={(department) => setPanel({ kind: "hire", managerKey: leadFor(doc, department) ?? coordinator?.key ?? null, department })}
              onAddDepartment={(name) => apply(() => addDepartment(doc, name).doc)}
              onRenameDepartment={(key, name) => onChange({ ...doc, departments: doc.departments.map((d) => (d.key === key ? { ...d, name: oneLine(name) } : d)) })}
              onRemoveDepartment={(key) => apply(() => {
                if (doc.employees.some((e) => e.department === key)) throw new Error("Move or remove the people in this department first");
                return { ...doc, departments: doc.departments.filter((d) => d.key !== key) };
              })} />
          )}
          {view === "collaboration" && (
            <CollaborationView doc={doc} readOnly={readOnly}
              onToggle={(from, to, allowed) => onChange(setCollaboration(doc, from, to, allowed))}
              onReset={() => onChange(resetCollaboration(doc))} />
          )}
        </div>
        {issues.length > 0 && (
          <div className="border-t border-line px-4 py-3" role="status">
            <div className="mb-1 text-xs font-medium text-err">Fix before applying</div>
            <ul className="grid gap-0.5 text-xs text-err">{issues.slice(0, 8).map((i, n) => <li key={n}>{i.message}</li>)}</ul>
          </div>
        )}
      </div>

      {sideOpen ? <aside className="min-w-0 rounded-2xl border border-line bg-surface lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
        {panel.kind === "employee" && selected && (
          <EmployeeEditor key={selected.key} doc={doc} employee={selected} readOnly={readOnly} href={hrefFor?.(selected.key)}
            onChange={(patch) => onChange(updateEmployee(doc, selected.key, patch))}
            onToggleCollaborator={(to, allowed) => onChange(setCollaboration(doc, selected.key, to, allowed))}
            onRemove={() => { onChange(removeEmployee(doc, selected.key)); setPanel({ kind: "none" }); }}
            onClose={() => setPanel({ kind: "none" })} />
        )}
        {panel.kind === "hire" && !readOnly && (
          <RolePicker doc={doc} managerKey={panel.managerKey} department={panel.department}
            onManager={(managerKey) => setPanel({ ...panel, managerKey })}
            onPick={(roleKey) => hire(roleKey, panel.managerKey, roleKey === "custom" ? panel.department : undefined)}
            onClose={() => setPanel({ kind: "none" })} />
        )}
      </aside> : <div className="rounded-2xl border border-line bg-surface"><OrgSummary doc={doc} /></div>}
    </div>
  );
}

function leadFor(doc: CompanyDoc, department: string): string | undefined {
  const inDept = doc.employees.filter((e) => e.department === department);
  return (inDept.find((e) => !inDept.some((m) => m.key === e.reportsTo)) ?? inDept[0])?.key;
}

// ---------- chart ----------

function OrgChart({ doc, selectedKey, status, readOnly, onSelect, onAddReport, onReparent }: {
  doc: CompanyDoc; selectedKey?: string; status?: Record<string, LiveStatus>; readOnly?: boolean;
  onSelect: (key: string) => void; onAddReport: (managerKey: string | null) => void; onReparent: (key: string, managerKey: string | null) => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const tree = useMemo(() => orgTree(doc.employees), [doc.employees]);
  const scroller = useRef<HTMLDivElement>(null);
  // Start centred on the founder when the chart is wider than the panel.
  useEffect(() => {
    const el = scroller.current;
    if (el && el.scrollWidth > el.clientWidth) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [tree.length]);
  // Fade the edges that hide people, so a wide chart reads as scrollable.
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const update = () => setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    el.addEventListener("scroll", update, { passive: true });
    return () => { ro.disconnect(); el.removeEventListener("scroll", update); };
  }, []);
  const blocked = useMemo(() => (dragging ? invalidManagers(doc, dragging) : new Set<string>()), [doc, dragging]);
  const deptName = (k: string) => doc.departments.find((d) => d.key === k)?.name ?? k;

  const dropProps = (target: string | null) => readOnly ? {} : {
    onDragOver: (e: DragEvent) => {
      if (!dragging || (target !== null && blocked.has(target))) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setOver(target ?? "__founder");
    },
    onDragLeave: () => setOver(null),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      const key = e.dataTransfer.getData("text/plain") || dragging;
      setOver(null); setDragging(null);
      if (key && (target === null || !blocked.has(target))) onReparent(key, target);
    },
  };

  const renderCard = (e: EmployeeSpec, compact: boolean): ReactNode => {
    const st = status?.[e.key];
    return (
      <div {...dropProps(e.key)} className={cx("group relative rounded-2xl", over === e.key && "ring-2 ring-fg")}>
        <button type="button" draggable={!readOnly}
          onDragStart={(ev) => { ev.dataTransfer.setData("text/plain", e.key); ev.dataTransfer.effectAllowed = "move"; setDragging(e.key); }}
          onDragEnd={() => { setDragging(null); setOver(null); }}
          onClick={() => onSelect(e.key)}
          aria-pressed={selectedKey === e.key}
          className={cx("flex items-center gap-2.5 rounded-2xl border bg-bg text-left transition-colors", compact ? "w-full px-2.5 py-2" : "w-44 px-3 py-2.5",
            selectedKey === e.key ? "border-fg" : "border-line hover:border-muted",
            dragging === e.key && "opacity-40", dragging && dragging !== e.key && blocked.has(e.key) && "opacity-30")}>
          <span aria-hidden className={cx("flex shrink-0 items-center justify-center rounded-full bg-raised font-semibold", compact ? "size-7 text-[10px]" : "size-9 text-xs")}>{initials(e.name)}</span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">{e.name}</span>
            <span className="block truncate text-xs text-muted">{e.title}</span>
            <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-faint">
              {!compact && <span className="truncate">{deptName(e.department)}</span>}
              {st && <span className={cx("inline-flex items-center gap-1", toneText[st.tone])}><span aria-hidden className="size-1.5 rounded-full bg-current" />{st.label}</span>}
            </span>
          </span>
        </button>
        {!readOnly && (
          <button type="button" onClick={() => onAddReport(e.key)} aria-label={`Hire someone who reports to ${e.name}`}
            className="absolute -bottom-2.5 left-1/2 hidden size-5 -translate-x-1/2 items-center justify-center rounded-full border border-line bg-surface text-xs leading-none text-muted hover:text-fg group-hover:flex group-focus-within:flex">+</button>
        )}
      </div>
    );
  };

  // Teams below a department lead are listed vertically, so wide companies stay readable.
  const renderStack = (nodes: OrgNode[]): ReactNode => (
    <div className="mt-3 grid w-44 gap-2 border-l border-line pl-3">
      {nodes.map((n) => (
        <div key={n.employee.key}>
          {renderCard(n.employee, true)}
          {n.children.length > 0 && renderStack(n.children)}
        </div>
      ))}
    </div>
  );

  const renderNode = (n: OrgNode, depth: number): ReactNode => (
    <li key={n.employee.key}>
      {renderCard(n.employee, false)}
      {n.children.length > 0 && (depth >= 1 ? renderStack(n.children) : <ul>{n.children.map((c) => renderNode(c, depth + 1))}</ul>)}
    </li>
  );

  if (doc.employees.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line px-4 py-12 text-center text-sm text-muted">
        Nobody here yet. {!readOnly && <button className="underline underline-offset-4" onClick={() => onAddReport(null)}>Hire your first employee</button>}
      </div>
    );
  }
  return (
    <>
    <div className="relative">
    {edges.left && <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 z-10 w-12 bg-gradient-to-r from-surface to-transparent" />}
    {edges.right && <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-10 w-12 bg-gradient-to-l from-surface to-transparent" />}
    <div ref={scroller} className="scroll-thin overflow-x-auto pb-4">
      <div className="org-tree mx-auto w-max min-w-full">
        <ul>
          <li>
            <div {...dropProps(null)} className={cx("rounded-2xl", over === "__founder" && "ring-2 ring-fg")}>
              <div className="flex w-48 items-center gap-2.5 rounded-2xl border border-dashed border-line px-3 py-2.5">
                <span aria-hidden className="flex size-9 items-center justify-center rounded-full bg-fg text-xs font-semibold text-bg">You</span>
                <span><span className="block text-sm font-semibold">You</span><span className="block text-xs text-muted">Founder &amp; CEO</span></span>
              </div>
            </div>
            <ul>{tree.map((n) => renderNode(n, 0))}</ul>
          </li>
        </ul>
      </div>
    </div>
    </div>
    {!readOnly && <p className="mt-2 text-center text-xs text-faint">Drag a card onto someone to change who they report to. Click a card to edit. Hover a card and press + to hire under them.</p>}
    </>
  );
}

// ---------- departments ----------

function DepartmentsView({ doc, status, readOnly, selectedKey, onSelect, onHire, onAddDepartment, onRenameDepartment, onRemoveDepartment }: {
  doc: CompanyDoc; status?: Record<string, LiveStatus>; readOnly?: boolean; selectedKey?: string;
  onSelect: (key: string) => void; onHire: (department: string) => void; onAddDepartment: (name: string) => void;
  onRenameDepartment: (key: string, name: string) => void; onRemoveDepartment: (key: string) => void;
}) {
  const [newName, setNewName] = useState("");
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {doc.departments.map((d) => {
        const people = doc.employees.filter((e) => e.department === d.key);
        return (
          <section key={d.key} className="rounded-2xl border border-line bg-bg p-3">
            <header className="mb-2 flex items-center gap-2">
              {readOnly ? <h3 className="text-sm font-semibold">{d.name}</h3> : (
                <input aria-label="Department name" value={d.name} maxLength={60} onChange={(e) => onRenameDepartment(d.key, e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-sm font-semibold hover:border-line focus:border-muted focus:outline-none" />
              )}
              <span className="text-xs text-faint tabular-nums">{people.length}</span>
            </header>
            {(d.description ?? DEPARTMENTS.find((x) => x.key === d.key)?.description) && <p className="mb-2 text-xs text-muted">{d.description ?? DEPARTMENTS.find((x) => x.key === d.key)?.description}</p>}
            <ul className="grid gap-1">
              {people.map((e) => (
                <li key={e.key}>
                  <button onClick={() => onSelect(e.key)} className={cx("flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-sm hover:bg-raised", selectedKey === e.key && "bg-raised")}>
                    <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full bg-raised text-[10px] font-semibold">{initials(e.name)}</span>
                    <span className="truncate font-medium">{e.name}</span>
                    <span className="truncate text-xs text-muted">{e.title}</span>
                    {status?.[e.key] && <span className={cx("ml-auto size-1.5 shrink-0 rounded-full bg-current", toneText[status[e.key]!.tone])} title={status[e.key]!.label} />}
                  </button>
                </li>
              ))}
              {people.length === 0 && <li className="px-2 py-1.5 text-xs text-faint">Nobody yet</li>}
            </ul>
            {!readOnly && (
              <div className="mt-2 flex gap-1">
                <button className={btnGhost} onClick={() => onHire(d.key)}>+ Hire here</button>
                {people.length === 0 && <button className={btnGhost} onClick={() => onRemoveDepartment(d.key)}>Remove</button>}
              </div>
            )}
          </section>
        );
      })}
      {!readOnly && doc.departments.length < LIMITS.maxDepartments && (
        <form className="flex items-start gap-2 rounded-2xl border border-dashed border-line p-3" onSubmit={(e) => { e.preventDefault(); if (newName.trim()) { onAddDepartment(newName); setNewName(""); } }}>
          <input aria-label="New department" value={newName} onChange={(e) => setNewName(oneLine(e.target.value))} maxLength={60} placeholder="New department (e.g. Partnerships)" className={inputCls} />
          <button className={btnSecondary} type="submit" disabled={!newName.trim()}>Add</button>
        </form>
      )}
    </div>
  );
}

// ---------- collaboration ----------

function CollaborationView({ doc, readOnly, onToggle, onReset }: { doc: CompanyDoc; readOnly?: boolean; onToggle: (from: string, to: string, allowed: boolean) => void; onReset: () => void }) {
  const people = doc.employees;
  if (people.length < 2) return <p className="text-sm text-muted">Collaboration needs at least two employees.</p>;
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-xl text-xs text-muted">Each row is who asks; each column is who they may ask for help (a message, not access to their history). Advice across areas, like an engineer briefing Sales, needs a tick here.</p>
        {!readOnly && <button className={btnSecondary} onClick={onReset}>Reset to org defaults</button>}
      </div>
      <div className="scroll-thin overflow-x-auto">
        <table className="border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 bg-surface px-2 py-1 text-left font-medium text-muted">Asks ↓ / can ask →</th>
              {people.map((p) => <th key={p.key} className="px-1 py-1 font-medium"><span className="block w-14 truncate" title={`${p.name} · ${p.title}`}>{p.name}</span></th>)}
            </tr>
          </thead>
          <tbody>
            {people.map((from) => (
              <tr key={from.key}>
                <th className="sticky left-0 bg-surface px-2 py-1 text-left font-medium whitespace-nowrap">{from.name} <span className="font-normal text-faint">{from.title}</span></th>
                {people.map((to) => (
                  <td key={to.key} className="border-t border-line px-1 py-1 text-center">
                    {from.key === to.key ? <span className="text-faint">·</span> : (
                      <input type="checkbox" aria-label={`${from.name} can ask ${to.name}`} disabled={readOnly} checked={from.collaborators.includes(to.key)}
                        onChange={(e) => onToggle(from.key, to.key, e.target.checked)} className="size-3.5 accent-current" />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- side panels ----------

function OrgSummary({ doc }: { doc: CompanyDoc }) {
  const coordinator = coordinatorOf(doc.employees);
  const links = doc.employees.reduce((n, e) => n + e.collaborators.length, 0);
  const jobs = doc.employees.reduce((n, e) => n + e.jobs.length, 0);
  return (
    <div className="grid gap-5 p-5 text-sm md:grid-cols-[1.2fr_1fr_1.4fr] md:items-start">
      <div>
        <h3 className="font-semibold">How this company works</h3>
        <p className="mt-1 text-muted">You set goals. {coordinator ? <><b className="text-fg">{coordinator.name}</b> ({coordinator.title})</> : "Your coordinator"} turns each goal into a plan, assigns tasks, follows up and brings you only the decisions that matter.</p>
      </div>
      <dl className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-bg p-2"><dt className="text-[11px] text-muted">People</dt><dd className="text-lg font-semibold tabular-nums">{doc.employees.length}</dd></div>
        <div className="rounded-xl bg-bg p-2"><dt className="text-[11px] text-muted">Who-can-ask links</dt><dd className="text-lg font-semibold tabular-nums">{links}</dd></div>
        <div className="rounded-xl bg-bg p-2"><dt className="text-[11px] text-muted">Recurring jobs</dt><dd className="text-lg font-semibold tabular-nums">{jobs}</dd></div>
      </dl>
      <ul className="grid gap-2 text-xs text-muted">
        <li>Every employee can propose initiatives, feature requests, issues and advice for other teams. Proposals go to the coordinator for triage, then to you.</li>
        <li>Every KPI says where its number comes from. If it needs a tool you have not connected, it shows &ldquo;no data&rdquo; instead of a made-up value.</li>
        <li>Employees never change their own permissions, budgets or reporting lines. Only you do, here.</li>
      </ul>
    </div>
  );
}

function RolePicker({ doc, managerKey, department, onManager, onPick, onClose }: {
  doc: CompanyDoc; managerKey: string | null; department?: string; onManager: (k: string | null) => void; onPick: (roleKey: string) => void; onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const hired = new Set(doc.employees.map((e) => e.roleKey));
  const match = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase());
  const roles = ROLES.filter((r) => !q || match(r.title) || match(r.summary) || match(r.department));
  const deptOrder = [...new Set([...(department ? [department] : []), ...DEPARTMENTS.map((d) => d.key)])];
  return (
    <div className="grid gap-3 p-5">
      <header className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Hire</h3>
        <button className={btnGhost} onClick={onClose} aria-label="Close">Close</button>
      </header>
      <label className="grid gap-1 text-xs">
        <span className="text-muted">Reports to</span>
        <select className={inputCls} value={managerKey ?? ""} onChange={(e) => onManager(e.target.value || null)}>
          <option value="">You (founder)</option>
          {doc.employees.map((e) => <option key={e.key} value={e.key}>{e.name} · {e.title}</option>)}
        </select>
      </label>
      <input className={inputCls} placeholder="Search roles…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search roles" />
      <div className="grid gap-4">
        {deptOrder.map((dk) => {
          const list = roles.filter((r) => r.department === dk);
          if (!list.length) return null;
          return (
            <div key={dk}>
              <div className="mb-1 text-[11px] font-medium tracking-wide text-faint uppercase">{DEPARTMENTS.find((d) => d.key === dk)?.name ?? dk}</div>
              <ul className="grid gap-1">
                {list.map((r) => (
                  <li key={r.key}>
                    <button onClick={() => onPick(r.key)} className="grid w-full gap-0.5 rounded-xl border border-transparent px-3 py-2 text-left hover:border-line hover:bg-bg">
                      <span className="flex items-center gap-2 text-sm font-medium">{r.title}{hired.has(r.key) && <span className="text-[11px] font-normal text-faint">already on the team</span>}</span>
                      <span className="text-xs text-muted">{r.summary}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        <button onClick={() => onPick("custom")} className="rounded-xl border border-dashed border-line px-3 py-2 text-left text-sm hover:bg-bg">
          <span className="font-medium">Custom role</span>
          <span className="block text-xs text-muted">Start blank and write the mission yourself.</span>
        </button>
      </div>
    </div>
  );
}

function metricValue(s: MetricSource): string {
  return s.kind === "workforce" ? `workforce:${s.metric}` : `integration:${s.integration}`;
}
function parseMetric(v: string): MetricSource {
  const [kind, id] = v.split(":");
  return kind === "workforce" ? { kind: "workforce", metric: id as keyof typeof WORKFORCE_METRICS } : { kind: "integration", integration: id as keyof typeof INTEGRATIONS };
}

function Labeled({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="grid gap-1 text-xs">
      <span className="font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="text-faint">{hint}</span>}
    </label>
  );
}

function EmployeeEditor({ doc, employee: e, readOnly, href, onChange, onToggleCollaborator, onRemove, onClose }: {
  doc: CompanyDoc; employee: EmployeeSpec; readOnly?: boolean; href?: string;
  onChange: (patch: Partial<Omit<EmployeeSpec, "key">>) => void; onToggleCollaborator: (to: string, allowed: boolean) => void; onRemove: () => void; onClose: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const bad = invalidManagers(doc, e.key);
  const role = roleByKey(e.roleKey);
  const others = doc.employees.filter((x) => x.key !== e.key);
  const askedBy = others.filter((x) => x.collaborators.includes(e.key));
  const setKpi = (i: number, k: Kpi | null) => onChange({ kpis: k ? e.kpis.map((x, n) => (n === i ? k : x)) : e.kpis.filter((_, n) => n !== i) });
  const setJob = (i: number, j: JobTemplate | null) => onChange({ jobs: j ? e.jobs.map((x, n) => (n === i ? j : x)) : e.jobs.filter((_, n) => n !== i) });
  return (
    <div className="grid gap-4 p-5">
      <header className="flex items-start gap-3">
        <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-raised text-sm font-semibold">{initials(e.name)}</span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold">{e.name}</h3>
          <p className="truncate text-xs text-muted">{e.title}{role ? "" : " · custom role"}</p>
          {href && <a className="text-xs underline underline-offset-4" href={href}>Open chat and work</a>}
        </div>
        <button className={btnGhost} onClick={onClose} aria-label="Close editor">Close</button>
      </header>
      <fieldset disabled={readOnly} className="grid gap-4">
        <div className="grid grid-cols-2 gap-2">
          <Labeled label="Name"><input className={inputCls} value={e.name} maxLength={60} onChange={(v) => onChange({ name: oneLine(v.target.value) })} /></Labeled>
          <Labeled label="Title"><input className={inputCls} value={e.title} maxLength={80} onChange={(v) => onChange({ title: oneLine(v.target.value) })} /></Labeled>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Labeled label="Department">
            <select className={inputCls} value={e.department} onChange={(v) => onChange({ department: v.target.value })}>
              {doc.departments.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}
              {DEPARTMENTS.filter((d) => !doc.departments.some((x) => x.key === d.key)).map((d) => <option key={d.key} value={d.key}>{d.name} (new)</option>)}
            </select>
          </Labeled>
          <Labeled label="Reports to">
            <select className={inputCls} value={e.reportsTo ?? ""} onChange={(v) => onChange({ reportsTo: v.target.value || null })}>
              <option value="">You (founder)</option>
              {others.map((m) => <option key={m.key} value={m.key} disabled={bad.has(m.key)}>{m.name} · {m.title}</option>)}
            </select>
          </Labeled>
        </div>
        <Labeled label="Mission"><textarea className={inputCls} rows={3} maxLength={600} value={e.mission} onChange={(v) => onChange({ mission: v.target.value })} /></Labeled>
        <Labeled label="Responsibilities" hint="One per line, up to 12.">
          <textarea className={inputCls} rows={4} value={e.responsibilities.join("\n")}
            onChange={(v) => onChange({ responsibilities: v.target.value.split("\n").slice(0, LIMITS.maxListItems).map((s) => s.slice(0, 200)) })}
            onBlur={() => onChange({ responsibilities: e.responsibilities.map((s) => s.trim()).filter(Boolean) })} />
        </Labeled>

        <div className="grid gap-2">
          <div className="flex items-center justify-between"><span className="text-xs font-medium text-muted">KPIs</span>
            {!readOnly && e.kpis.length < LIMITS.maxListItems && <button type="button" className={btnGhost} onClick={() => onChange({ kpis: [...e.kpis, { name: "New KPI", target: "", source: { kind: "workforce", metric: "tasks_completed" } }] })}>+ KPI</button>}
          </div>
          {e.kpis.length === 0 && <p className="text-xs text-faint">No KPIs. Measurable roles work better.</p>}
          {e.kpis.map((k, i) => (
            <div key={i} className="grid gap-1.5 rounded-xl border border-line bg-bg p-2">
              <div className="flex gap-1.5">
                <input aria-label="KPI name" className={inputCls} value={k.name} maxLength={80} onChange={(v) => setKpi(i, { ...k, name: oneLine(v.target.value) })} />
                {!readOnly && <button type="button" className={btnGhost} aria-label={`Remove KPI ${k.name}`} onClick={() => setKpi(i, null)}>×</button>}
              </div>
              <input aria-label="KPI target" className={inputCls} placeholder="Target, e.g. ≥ 3 a week" value={k.target} maxLength={120} onChange={(v) => setKpi(i, { ...k, target: oneLine(v.target.value) })} />
              <select aria-label="Data source" className={inputCls} value={metricValue(k.source)} onChange={(v) => setKpi(i, { ...k, source: parseMetric(v.target.value) })}>
                <optgroup label="Measured by Workforce">{Object.entries(WORKFORCE_METRICS).map(([m, label]) => <option key={m} value={`workforce:${m}`}>{label}</option>)}</optgroup>
                <optgroup label="Needs a connected tool (shows no data until then)">{Object.entries(INTEGRATIONS).map(([m, label]) => <option key={m} value={`integration:${m}`}>{label}</option>)}</optgroup>
              </select>
            </div>
          ))}
        </div>

        <div className="grid gap-1.5">
          <span className="text-xs font-medium text-muted">Can ask for help</span>
          <div className="flex flex-wrap gap-1">
            {others.map((x) => {
              const on = e.collaborators.includes(x.key);
              return (
                <button type="button" key={x.key} aria-pressed={on} onClick={() => onToggleCollaborator(x.key, !on)}
                  className={cx("rounded-full border px-2.5 py-1 text-xs", on ? "border-fg bg-fg text-bg" : "border-line text-muted hover:text-fg")}>{x.name}</button>
              );
            })}
          </div>
          <span className="text-[11px] text-faint">{askedBy.length ? `Can be asked by ${askedBy.map((x) => x.name).join(", ")}.` : "Nobody can ask them yet."}</span>
        </div>

        <Labeled label="Daily token budget" hint={`Empty uses the company default (${doc.company.dailyTokenBudget.toLocaleString("en-US")}). Work stops for the day when it is reached.`}>
          <input className={inputCls} type="number" min={10000} max={10000000} step={10000} value={e.dailyTokenBudget ?? ""} placeholder={String(doc.company.dailyTokenBudget)}
            onChange={(v) => onChange({ dailyTokenBudget: v.target.value === "" ? null : Math.max(10000, Math.min(10_000_000, Number(v.target.value))) })} />
        </Labeled>

        <div className="grid gap-2">
          <div className="flex items-center justify-between"><span className="text-xs font-medium text-muted">Recurring jobs</span>
            {!readOnly && e.jobs.length < 6 && <button type="button" className={btnGhost} onClick={() => onChange({ jobs: [...e.jobs, { name: "Weekly update", schedule: { preset: "weekly", day: "mon", time: "09:00" }, instructions: "" }] })}>+ Job</button>}
          </div>
          {e.jobs.length === 0 && <p className="text-xs text-faint">No scheduled work. Jobs run on the OpenClaw scheduler and spend tokens.</p>}
          {e.jobs.map((j, i) => (
            <div key={i} className="grid gap-1.5 rounded-xl border border-line bg-bg p-2">
              <div className="flex gap-1.5">
                <input aria-label="Job name" className={inputCls} value={j.name} maxLength={80} onChange={(v) => setJob(i, { ...j, name: oneLine(v.target.value) })} />
                {!readOnly && <button type="button" className={btnGhost} aria-label={`Remove job ${j.name}`} onClick={() => setJob(i, null)}>×</button>}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <select aria-label="Repeats" className={inputCls} value={j.schedule.preset}
                  onChange={(v) => { const p = v.target.value; setJob(i, { ...j, schedule: p === "weekly" ? { preset: "weekly", day: "mon", time: j.schedule.time } : { preset: p as "daily" | "weekdays", time: j.schedule.time } }); }}>
                  <option value="daily">Every day</option><option value="weekdays">Weekdays</option><option value="weekly">Weekly</option>
                </select>
                {j.schedule.preset === "weekly" ? (
                  <select aria-label="Day" className={inputCls} value={j.schedule.day} onChange={(v) => setJob(i, { ...j, schedule: { preset: "weekly", day: v.target.value as Weekday, time: j.schedule.time } })}>
                    {WEEKDAY_KEYS.map((d) => <option key={d} value={d}>{d[0]!.toUpperCase() + d.slice(1)}</option>)}
                  </select>
                ) : <span />}
                <input aria-label="Time" type="time" className={inputCls} value={j.schedule.time} onChange={(v) => v.target.value && setJob(i, { ...j, schedule: { ...j.schedule, time: v.target.value } })} />
              </div>
              <textarea aria-label="What to do" className={inputCls} rows={3} maxLength={2000} placeholder="What to do on each run" value={j.instructions} onChange={(v) => setJob(i, { ...j, instructions: v.target.value })} />
            </div>
          ))}
        </div>
      </fieldset>
      {role && (
        <details className="text-xs text-muted">
          <summary className="cursor-pointer">How a {role.title} works here</summary>
          <ul className="mt-2 grid list-disc gap-1 pl-4">{role.playbook.map((p, i) => <li key={i}>{p}</li>)}</ul>
        </details>
      )}
      {!readOnly && (
        <div className="border-t border-line pt-3">
          {confirm
            ? <div className="flex items-center gap-2 text-xs"><span className="text-muted">Their reports move up to their manager.</span><button className={cx(btn, "border-line text-err hover:border-err")} onClick={onRemove}>Remove {e.name}</button><button className={btnGhost} onClick={() => setConfirm(false)}>Keep</button></div>
            : <button className={btnGhost} onClick={() => setConfirm(true)}>Remove from company…</button>}
        </div>
      )}
    </div>
  );
}
