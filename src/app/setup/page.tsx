import { redirect } from "next/navigation";
import { ensureSetupToken, isSetUp } from "@/server/auth/session";
import { AuthForm } from "@/components/auth-form";
import { Logo } from "@/components/shell/brand";

export const dynamic = "force-dynamic";
export default function SetupPage() {
  if (isSetUp()) redirect("/login");
  ensureSetupToken();
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo size={36} />
          <h1 className="mt-5 text-2xl font-semibold tracking-tight">Welcome to Workforce</h1>
          <p className="mt-1.5 text-sm text-muted">Choose a password for this computer. Next you will design your company.</p>
        </div>
        <div className="rounded-3xl border border-line bg-surface p-6">
          <AuthForm mode="setup" />
          <p className="mt-4 text-xs text-faint">
            Docker install: read the one-time setup token with <code className="font-mono">docker compose exec workforce cat /data/setup-token</code>. The desktop app fills it in for you.
          </p>
        </div>
      </div>
    </main>
  );
}
