"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
  return (
    <Link href={href} aria-current={active ? "page" : undefined}
      className={`flex min-w-0 items-center rounded-[2px] px-2 py-1.5 ${active ? "bg-fg text-bg" : "hover:bg-bg"}`}>
      {children}
    </Link>
  );
}
