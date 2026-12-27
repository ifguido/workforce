"use client";
import { useRouter } from "next/navigation";
import { apiFetch } from "./client-api";

export function LogoutButton() {
  const router = useRouter();
  return (
    <button className="w-full px-2 py-1.5 text-left text-sm text-muted hover:text-fg"
      onClick={async () => { await apiFetch("/api/auth/logout", { method: "POST", body: {} }).catch(() => undefined); router.replace("/login"); router.refresh(); }}>
      Sign out
    </button>
  );
}
