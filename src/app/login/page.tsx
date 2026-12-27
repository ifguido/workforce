import { redirect } from "next/navigation";
import { isSetUp } from "@/server/auth/session";
import { AuthForm } from "@/components/auth-form";
import { Logo } from "@/components/shell/brand";

export const dynamic = "force-dynamic";
export default function LoginPage() {
  if (!isSetUp()) redirect("/setup");
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center"><Logo size={36} /><h1 className="mt-5 text-2xl font-semibold tracking-tight">Sign in</h1></div>
        <div className="rounded-3xl border border-line bg-surface p-6"><AuthForm mode="login" /></div>
      </div>
    </main>
  );
}
