"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError, usePoll } from "./client-api";
import { Button, ErrorNote, Field, Input, Textarea } from "./ui";
import type { Employee, RuntimeHealth } from "@/domain/types";

type Props = { initial?: Employee; onSaved?: (e: Employee) => void };

export function EmployeeForm({ initial, onSaved }: Props) {
  const router = useRouter();
  const { data } = usePoll<{ employees: Employee[] }>("/api/employees", 30_000);
  const { data: h } = usePoll<{ runtime: RuntimeHealth }>("/api/health", 30_000);
  const [name, setName] = useState(initial?.name ?? "");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [mission, setMission] = useState(initial?.mission ?? "");
  const [colleagues, setColleagues] = useState<string[]>(initial?.collaboratorIds ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const others = (data?.employees ?? []).filter((e) => e.id !== initial?.id);
  const offline = h?.runtime && !h.runtime.connected;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { name, title, mission, collaboratorIds: colleagues, toolGrantIds: ["colleagues"] };
      const res = initial
        ? await apiFetch<{ employee: Employee }>(`/api/employees/${initial.id}`, { method: "PATCH", body: { name, title, mission, collaboratorIds: colleagues } })
        : await apiFetch<{ employee: Employee }>("/api/employees", { method: "POST", body });
      onSaved?.(res.employee);
      if (!initial) router.push(`/employees/${res.employee.id}`);
      router.refresh();
    } catch (err) {
      setError(err as ApiError); // inputs are kept for retry
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid max-w-2xl gap-5">
      <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required placeholder="Oliver" /></Field>
      <Field label="Job title"><Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required placeholder="Sales Manager" /></Field>
      <Field label="Responsibilities" hint="What this person owns. Recurring work is added later as jobs.">
        <Textarea value={mission} onChange={(e) => setMission(e.target.value)} maxLength={8000} rows={5} required />
      </Field>
      <fieldset className="grid gap-2 text-sm">
        <legend className="mb-1 font-medium">Tools</legend>
        <label className="flex items-center gap-2"><input type="checkbox" checked readOnly aria-readonly /> Ask colleagues <span className="text-xs text-muted">(only those selected below)</span></label>
        {["Web search", "External sends (email, posts)", "Shell / files"].map((t) => (
          <label key={t} className="flex items-center gap-2 text-muted"><input type="checkbox" disabled /> {t} <span className="text-xs">— not available in this release</span></label>
        ))}
      </fieldset>
      <fieldset className="grid gap-2 text-sm">
        <legend className="mb-1 font-medium">Colleagues this employee may ask for help</legend>
        {others.length === 0 && <span className="text-xs text-muted">No other employees yet. You can add colleagues later.</span>}
        {others.map((o) => (
          <label key={o.id} className="flex items-center gap-2">
            <input type="checkbox" checked={colleagues.includes(o.id)}
              onChange={(e) => setColleagues((c) => (e.target.checked ? [...c, o.id] : c.filter((x) => x !== o.id)))} />
            {o.name} <span className="text-muted">· {o.title}</span>
          </label>
        ))}
        <span className="text-xs text-muted">Permission is one-way: they can send requests to these colleagues, not read their conversations.</span>
      </fieldset>
      <div className="text-xs text-muted">Model: {h?.runtime.defaultModel ? <span className="font-mono">{h.runtime.defaultModel}</span> : "Gateway default"} (inherited)</div>
      <ErrorNote error={error} />
      <div className="flex gap-2">
        <Button variant="primary" type="submit" disabled={busy || Boolean(offline)}>{busy ? (initial ? "Saving…" : "Hiring…") : initial ? "Save changes" : "Hire employee"}</Button>
        {offline && <span className="self-center text-xs text-err">Gateway offline — changes are disabled</span>}
      </div>
    </form>
  );
}
