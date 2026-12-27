"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError } from "./client-api";
import { Button, ErrorNote, Field, Input } from "./ui";

export function AuthForm({ mode }: { mode: "login" | "setup" }) {
  const [password, setPassword] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const [desktop, setDesktop] = useState(false);
  // The desktop app knows its own setup token (it created the data folder), so the founder never copies it.
  useEffect(() => {
    const api = (window as unknown as { workforceDesktop?: { getSetupToken?: () => Promise<string | null> } }).workforceDesktop;
    if (mode !== "setup" || !api?.getSetupToken) return;
    api.getSetupToken().then((t) => { if (t) { setSetupToken(t); setDesktop(true); } }, () => undefined);
  }, [mode]);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await apiFetch(mode === "login" ? "/api/auth/login" : "/api/auth/setup", { method: "POST", body: mode === "login" ? { password } : { setupToken, password } });
          router.replace(mode === "setup" ? "/onboarding" : "/");
          router.refresh();
        } catch (err) {
          setError(err as ApiError);
        } finally {
          setBusy(false);
        }
      }}
    >
      {mode === "setup" && !desktop && (
        <Field label="Setup token" hint="One-time token created on the server with owner-only permissions.">
          <Input value={setupToken} onChange={(e) => setSetupToken(e.target.value)} autoComplete="off" spellCheck={false} required />
        </Field>
      )}
      <Field label={mode === "setup" ? "New password (12+ characters)" : "Password"}>
        <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "setup" ? "new-password" : "current-password"} minLength={mode === "setup" ? 12 : 1} required />
      </Field>
      <ErrorNote error={error} />
      <Button variant="primary" type="submit" disabled={busy} className="w-full">{mode === "login" ? "Sign in" : "Create password"}</Button>
    </form>
  );
}
