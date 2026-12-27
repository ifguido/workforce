import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

export const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");

export function Button({ variant = "secondary", size = "md", className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost"; size?: "sm" | "md" }) {
  return (
    <button
      {...p}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-full border font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40",
        size === "sm" ? "h-7 px-3 text-xs" : "h-9 px-4 text-sm",
        variant === "primary" && "border-fg bg-fg text-bg hover:opacity-90",
        variant === "secondary" && "border-line bg-surface hover:bg-raised",
        variant === "danger" && "border-line bg-surface text-err hover:border-err",
        variant === "ghost" && "border-transparent text-muted hover:bg-raised hover:text-fg",
        className,
      )}
    />
  );
}

export function Field({ label, hint, children, error }: { label: string; hint?: string; children: ReactNode; error?: string }) {
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {hint && !error && <span className="text-xs text-muted">{hint}</span>}
      {error && <span className="text-xs text-err" role="alert">{error}</span>}
    </label>
  );
}

const inputCls = "w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm placeholder:text-faint focus:border-muted focus:outline-none";
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(inputCls, "h-9", p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(inputCls, p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(inputCls, "h-9", p.className)} />;

const tones = {
  ok: "text-ok",
  warn: "text-warn",
  err: "text-err",
  muted: "text-muted",
  fg: "text-fg",
};
export function Badge({ tone = "muted", children }: { tone?: keyof typeof tones; children: ReactNode }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2 py-0.5 text-xs font-medium whitespace-nowrap", tones[tone])}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

export function statusTone(s?: string): keyof typeof tones {
  switch (s) {
    case "ready": case "ok": case "completed": case "online": case "enabled": case "done": case "validated": case "approved": case "delivered": return "ok";
    case "provisioning": case "queued": case "running": case "working": case "connecting": case "pending": case "planning": case "active": case "reviewing": case "triaging": case "awaiting_founder": case "awaiting_approval": case "proposed": case "needs_input": return "warn";
    case "degraded": case "failed": case "error": case "forbidden": case "offline": case "auth_failed": case "pairing_required": case "aborted": case "blocked": case "needs_review": case "rejected": return "err";
    default: return "muted";
  }
}

export const humanStatus = (s: string) => s.replace(/_/g, " ");

export function Section({ title, actions, children, className }: { title: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("min-w-0 rounded-2xl border border-line bg-surface", className)}>
      <header className="flex items-center justify-between gap-2 px-5 pt-4 pb-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {actions}
      </header>
      <div className="px-5 pb-5">{children}</div>
    </section>
  );
}

/** Standard page width and padding (Home and chat use their own full-height layouts). */
export function Page({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return <div className={cx("mx-auto w-full px-4 py-6 md:px-8 md:py-10", wide ? "max-w-[1400px]" : "max-w-[1100px]")}>{children}</div>;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-2xl text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Mono({ children, title }: { children: ReactNode; title?: string }) {
  return <span title={title} className="font-mono text-xs text-muted">{children}</span>;
}

export function ErrorNote({ error }: { error: { code?: string; message: string } | null | undefined }) {
  if (!error) return null;
  return (
    <div role="alert" className="rounded-xl border border-line bg-surface px-3 py-2 text-sm text-err">
      <span className="font-mono text-xs">{error.code}</span> {error.message}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-line px-4 py-10 text-center text-sm text-muted">{children}</div>;
}

export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-4 py-3">
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</div>
      {note && <div className="mt-0.5 text-xs text-faint">{note}</div>}
    </div>
  );
}

export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full bg-raised font-semibold text-fg" style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}>
      {initials(name)}
    </span>
  );
}

export function fmtTime(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}
export function fmtAgo(iso?: string | null) {
  if (!iso) return "—";
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return fmtTime(iso);
}
export function fmtTokens(n?: number | null) {
  if (n === null || n === undefined) return "—";
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);
}
export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
}
