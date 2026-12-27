// Redaction for anything that may reach logs, API responses or evidence files.
// Conservative: removes bearer tokens, long hex/base64url secrets, PEM blocks and
// common provider key shapes. Never rely on this to make secrets safe to store.
const PATTERNS: Array<[RegExp, string]> = [
  [/-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/g, "[REDACTED_PEM]"],
  [/\b(sk-(?:ant-|proj-|or-)?[A-Za-z0-9_-]{16,})\b/g, "[REDACTED_KEY]"],
  [/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{4,}/gi, "$1 [REDACTED]"],
  [/("?(?:token|password|secret|apiKey|api_key|deviceToken|authorization)"?\s*[:=]\s*)"[^"]{6,}"/gi, '$1"[REDACTED]"'],
  [/\b[a-f0-9]{48,}\b/gi, "[REDACTED_HEX]"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*/g, "[REDACTED_JWT]"],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]"],
];

export function redact(input: string): string {
  let out = input;
  for (const [re, replacement] of PATTERNS) out = out.replace(re, replacement);
  return out;
}

export function redactDeep<T>(value: T): T {
  if (typeof value === "string") return redact(value) as T;
  if (Array.isArray(value)) return value.map(redactDeep) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = /token|password|secret|apikey|api_key|privatekey|authorization|cookie/i.test(k)
        ? "[REDACTED]"
        : redactDeep(v);
    }
    return out as T;
  }
  return value;
}
