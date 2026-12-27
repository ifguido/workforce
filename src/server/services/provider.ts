// Bring-your-own AI provider, set from the app. The key goes straight to OpenClaw's own auth
// store through models.authSetApiKey; Workforce never writes it to disk, logs or returns it.
import { runtime } from "../runtime/openclaw-adapter";
import { errors } from "../../domain/errors";
import { recordDecision } from "./ledger";

export const PROVIDERS = [
  { id: "openai", name: "OpenAI", keyHint: "sk-…", keyUrl: "https://platform.openai.com/api-keys" },
  { id: "anthropic", name: "Anthropic", keyHint: "sk-ant-…", keyUrl: "https://console.anthropic.com/settings/keys" },
  { id: "openrouter", name: "OpenRouter", keyHint: "sk-or-…", keyUrl: "https://openrouter.ai/keys" },
  { id: "google", name: "Google Gemini", keyHint: "AIza…", keyUrl: "https://aistudio.google.com/apikey" },
] as const;
export type ProviderId = (typeof PROVIDERS)[number]["id"];
export const PROVIDER_IDS = PROVIDERS.map((p) => p.id) as [ProviderId, ...ProviderId[]];

type ModelsList = {
  models?: Array<{ id: string; provider: string; name?: string; tags?: string[]; available?: boolean; unavailableReason?: string; recommended?: boolean; contextWindow?: number }>;
  // What happened when the Gateway checked each provider's credential, e.g. "auth-rejected".
  providerOutcomes?: Array<{ provider: string; profileId?: string; status: string }>;
};

export async function setProviderKey(provider: ProviderId, apiKey: string) {
  const r = await runtime().call<{ provider: string; profileId: string; warning?: string; billingRouteWarnings?: string[] }>("models.authSetApiKey", { provider, apiKey });
  recordDecision("company", "1", "provider_key_saved", "founder", `${provider} · profile ${r.profileId}`);
  return { provider: r.provider, profileId: r.profileId, warning: r.warning ?? null, billingRouteWarnings: r.billingRouteWarnings ?? [] };
}

/** Models the Gateway itself offers for a provider; the app never invents model ids. */
export async function providerModels(provider: ProviderId) {
  const r = await runtime().call<ModelsList>("models.list", { provider, view: "all" });
  const models = (r.models ?? []).filter((m) => m.provider === provider).slice(0, 100)
    .map((m) => ({ ref: `${m.provider}/${m.id}`, id: m.id, name: m.name ?? m.id, available: m.available !== false, unavailableReason: m.unavailableReason ?? null, isDefault: Boolean(m.recommended || m.tags?.includes("default")) }));
  const outcome = (r.providerOutcomes ?? []).find((o) => o.provider === provider) ?? null;
  return { models, outcome: outcome ? { status: outcome.status, profileId: outcome.profileId ?? null } : null };
}

export async function setDefaultModel(ref: string) {
  const slash = ref.indexOf("/");
  const provider = ref.slice(0, slash) as ProviderId;
  if (slash < 1 || !PROVIDER_IDS.includes(provider)) throw errors.validation("Unknown provider");
  const { models } = await providerModels(provider);
  const m = models.find((x) => x.ref === ref);
  if (!m) throw errors.validation("The Gateway does not offer that model for this provider");
  if (!m.available) throw errors.validation(`That model is not usable yet (${m.unavailableReason ?? "unavailable"})`);
  const rt = runtime();
  const cfg = await rt.call<{ hash?: string }>("config.get", {});
  await rt.call("config.patch", { raw: JSON.stringify({ agents: { defaults: { model: { primary: ref } } } }), baseHash: cfg.hash, note: "workforce: default model", response: "summary" });
  recordDecision("company", "1", "default_model_set", "founder", ref);
  return { model: ref };
}
