import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isSetUp, SESSION_COOKIE, verifySession } from "@/server/auth/session";
import { Onboarding } from "@/components/onboarding";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  if (!isSetUp()) redirect("/setup");
  const jar = await cookies();
  if (!verifySession(jar.get(SESSION_COOKIE)?.value)) redirect("/login");
  return <Onboarding timezone={Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"} />;
}
