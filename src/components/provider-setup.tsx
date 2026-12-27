"use client";
import { useState } from "react";
import { apiFetch, ApiError, usePoll } from "./client-api";
import { Badge, Button, ErrorNote, Input, Mono, Select, cx } from "./ui";
import type { RuntimeHealth } from "@/domain/types";

type Provider = { id: string; name: string; keyHint: string; keyUrl: string };
type Model = { ref: string; id: string; name: string; available: boolean; unavailableReason: string | null; isDefault: boolean };
type Outcome = { status: string; profileId: string | null } | null;

// The Gateway's own words for a credential check, said plainly.
function outcomeText(o: Outcome, provider: string): { tone: "ok" | "err" | "warn"; text: string } | null {
  if (!o) return null;
  if (/rejected|invalid|failed|denied/i.test(o.status)) return { tone: "err", text: `${provider} rejected this key (${o.status}). Check that you copied it whole, or create a new one.` };
  if (/ok|valid|ready|accepted/i.test(o.status)) return { tone: "ok", text: `${provider} accepted the key.` };
  return { tone: "warn", text: `${provider} key check: ${o.status}` };
}

/** Connect an AI provider with your own API key, then pick the default model the Gateway offers. */
export function ProviderSetup({ onReady }: { onReady?: () => void }) {
  const health = usePoll<{ runtime: RuntimeHealth }>("/api/health", 5000);
  const list = usePoll<{ providers: Provider[] }>("/api/provider", 600_000);
  const [provider, setProvider] = useState("openai");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [saved, setSaved] = useState<{ profileId: string; warning: string | null; billingRouteWarnings: string[] } | null>(null);
  const [models, setModels] = useState<Model[] | null>(null);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [checking, setChecking] = useState(false);
  const [model, setModel] = useState("");
  const rt = health.data?.runtime;
  const p = list.data?.providers.find((x) => x.id === provider);

  // Right after a key is saved the Gateway checks it and refreshes its catalog; poll briefly until it answers.
  const loadModels = async (id: string) => {
    setChecking(true);
    try {
      let r = { models: [] as Model[], outcome: null as Outcome };
      for (let i = 0; i < 10; i++) {
        r = await apiFetch<{ models: Model[]; outcome: Outcome }>(`/api/provider/models?provider=${id}`);
        if (r.outcome || r.models.some((m) => m.available)) break;
        await new Promise((res) => setTimeout(res, 3000));
      }
      setModels(r.models);
      setOutcome(r.outcome);
      const usable = r.models.filter((m) => m.available);
      setModel(usable.find((m) => m.isDefault)?.ref ?? usable[0]?.ref ?? "");
    } finally { setChecking(false); }
  };
  const check = outcomeText(outcome, p?.name ?? provider);
  const usableCount = models?.filter((m) => m.available).length ?? 0;

  return (
    <div className="grid gap-5">
      {rt && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Now:</span>
          {rt.modelReady === true ? <Badge tone="ok">ready</Badge> : rt.modelReady === false ? <Badge tone="err">no usable model</Badge> : <Badge>unknown</Badge>}
          <Mono>{rt.defaultModel ?? "no default model"}</Mono>
          <span className="text-xs text-faint">billing route: {rt.providerMode}</span>
        </div>
      )}
      <div className="grid gap-2">
        <span className="text-sm font-medium">Provider</span>
        <div className="flex flex-wrap gap-2">
          {list.data?.providers.map((x) => (
            <button key={x.id} type="button" aria-pressed={provider === x.id} onClick={() => { setProvider(x.id); setSaved(null); setModels(null); setOutcome(null); setError(null); }}
              className={cx("rounded-full border px-3.5 py-1.5 text-sm", provider === x.id ? "border-fg bg-fg text-bg" : "border-line hover:bg-raised")}>{x.name}</button>
          ))}
        </div>
      </div>
      <form className="grid gap-2" onSubmit={async (e) => {
        e.preventDefault();
        setBusy("key"); setError(null);
        try {
          const r = await apiFetch<{ profileId: string; warning: string | null; billingRouteWarnings: string[] }>("/api/provider/key", { method: "POST", body: { provider, apiKey: key } });
          setKey(""); setSaved(r);
          await loadModels(provider);
        } catch (x) { setError(x as ApiError); } finally { setBusy(null); }
      }}>
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">{p?.name ?? "Provider"} API key</span>
          <Input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder={p?.keyHint} aria-describedby="key-help" />
          <span id="key-help" className="text-xs text-muted">
            Get one at <a className="underline underline-offset-4" href={p?.keyUrl} target="_blank" rel="noopener noreferrer">{p?.keyUrl.replace(/^https:\/\//, "")}</a>. It is handed to OpenClaw on this computer and stored in its own credential store. Workforce does not keep a copy. Usage is billed by {p?.name ?? "the provider"} to you.
          </span>
        </label>
        <div><Button variant="primary" type="submit" disabled={key.trim().length < 8 || busy !== null}>{busy === "key" ? "Saving…" : "Save key"}</Button></div>
      </form>
      {saved && (
        <div className="grid gap-1 rounded-xl bg-bg px-3 py-2 text-sm">
          <span>Saved as OpenClaw profile <Mono>{saved.profileId}</Mono>.</span>
          {saved.warning && <span className="text-warn">{saved.warning}</span>}
          {saved.billingRouteWarnings.map((w, i) => <span key={i} className="text-warn">{w}</span>)}
          {checking && <span className="text-muted">Checking the key with {p?.name ?? provider}…</span>}
          {check && <span role="status" className={check.tone === "err" ? "text-err" : check.tone === "ok" ? "text-ok" : "text-warn"}>{check.text}</span>}
        </div>
      )}
      {models && (
        <form className="grid gap-2" onSubmit={async (e) => {
          e.preventDefault();
          setBusy("model"); setError(null);
          try { await apiFetch("/api/provider/model", { method: "POST", body: { model } }); await health.refresh(); onReady?.(); } catch (x) { setError(x as ApiError); } finally { setBusy(null); }
        }}>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Default model for every employee</span>
            {models.length === 0 ? <span className="text-sm text-muted">The Gateway lists no models for this provider yet.</span> : (
              <Select value={model} onChange={(e) => setModel(e.target.value)}>
                {usableCount === 0 && <option value="">No usable model yet</option>}
                {models.map((m) => <option key={m.ref} value={m.ref} disabled={!m.available}>{m.name}{m.isDefault ? " (recommended)" : ""}{m.available ? "" : ` (unavailable: ${m.unavailableReason ?? "unknown"})`}</option>)}
              </Select>
            )}
            {models.length > 0 && usableCount === 0 && <span className="text-xs text-muted">OpenClaw lists {models.length} models for {p?.name ?? provider}, but none can be used with this key yet.</span>}
          </label>
          <div><Button variant="primary" type="submit" disabled={!model || busy !== null}>{busy === "model" ? "Setting…" : "Use this model"}</Button></div>
        </form>
      )}
      <ErrorNote error={error} />
      <details className="text-xs text-muted">
        <summary className="cursor-pointer">Use a ChatGPT or Claude subscription instead</summary>
        <p className="mt-2">The desktop app uses an API key for now. Subscriptions sign in through OpenClaw&apos;s own login on the host: with the Docker install run <code className="font-mono">./scripts/connect-provider.sh openai-oauth</code> or <code className="font-mono">anthropic-token</code>; see docs/installation.md. Saving an API key here can move models from a subscription to metered billing; OpenClaw reports it above when that happens.</p>
      </details>
    </div>
  );
}
