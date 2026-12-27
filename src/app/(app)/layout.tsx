import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isSetUp, SESSION_COOKIE, verifySession } from "@/server/auth/session";
import { navState } from "@/server/services/nav";
import { HealthBanner } from "@/components/health-banner";
import { Sidebar } from "@/components/shell/sidebar";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (!isSetUp()) redirect("/setup");
  const jar = await cookies();
  if (!verifySession(jar.get(SESSION_COOKIE)?.value)) redirect("/login");
  const nav = navState();
  // A brand-new install starts by building the company. Installs that already have employees
  // (created before companies existed) are never forced through onboarding.
  if (!nav.company.exists && nav.employees.length === 0) redirect("/onboarding");
  return (
    <Sidebar initial={nav}>
      <HealthBanner />
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</main>
    </Sidebar>
  );
}
