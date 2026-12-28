"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { apiFetch, usePoll } from "../client-api";
import { Avatar, cx } from "../ui";
import { Logo } from "./brand";
import { IconActivity, IconChart, IconChevron, IconClock, IconHome, IconLogout, IconMenu, IconOrg, IconPanel, IconPlus, IconSettings, IconWork } from "./icons";
import type { NavState } from "@/server/services/nav";

function Item({ href, icon, label, badge, collapsed, onNavigate }: { href: string; icon: ReactNode; label: string; badge?: number; collapsed: boolean; onNavigate: () => void }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
  return (
    <Link href={href} onClick={onNavigate} aria-current={active ? "page" : undefined} title={collapsed ? label : undefined}
      className={cx("flex h-9 items-center gap-3 rounded-full px-3 text-sm transition-colors", active ? "bg-raised font-medium text-fg" : "text-muted hover:bg-raised/60 hover:text-fg", collapsed && "justify-center px-0")}>
      <span className="shrink-0">{icon}</span>
      {!collapsed && <span className="truncate">{label}</span>}
      {!collapsed && badge ? <span className="ml-auto rounded-full bg-warn px-1.5 text-[11px] font-semibold text-bg tabular-nums" aria-label={`${badge} need you`}>{badge}</span> : null}
      {collapsed && badge ? <span className="absolute ml-5 -mt-5 size-2 rounded-full bg-warn" /> : null}
    </Link>
  );
}

/**
 * The Chief of Staff sits above the org, pinned at the top. Whatever needs the founder hangs off
 * it: stuck work opens the conversation with them, plans and proposals open Work.
 */
function Coordinator({ nav, collapsed, onNavigate }: { nav: NavState; collapsed: boolean; onNavigate: () => void }) {
  const path = usePathname();
  const c = nav.coordinator;
  const n = nav.needsYou;
  const warn = n > 0;
  const label = n === 1 ? "1 thing needs you" : `${n} things need you`;
  if (!c) {
    if (!warn) return null;
    return <Link href="/work" onClick={onNavigate} className="mx-3 mb-3 block rounded-2xl border border-warn/60 bg-warn/10 px-3 py-2 text-xs font-semibold text-warn">{label}</Link>;
  }
  const href = `/employees/${c.id}`;
  if (collapsed) {
    return (
      <Link href={href} onClick={onNavigate} title={`${c.name} · ${c.title}${warn ? ` · ${label}` : ""}`} className="relative mx-auto mb-2 block">
        <Avatar name={c.name} size={32} />
        {warn && <span className="absolute -top-1 -right-1 rounded-full bg-warn px-1 text-[10px] font-semibold text-bg tabular-nums">{n}</span>}
      </Link>
    );
  }
  return (
    <section aria-label={`${c.name}, ${c.title}`} className={cx("mx-3 mb-3 rounded-2xl border p-1.5", warn ? "border-warn/60 bg-warn/10" : "border-line bg-surface")}>
      <Link href={href} onClick={onNavigate} aria-current={path === href ? "page" : undefined}
        className={cx("flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-raised", path === href && "bg-raised")}>
        <span className="relative">
          <Avatar name={c.name} size={30} />
          <span className={cx("absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-surface", c.working ? "bg-warn" : c.status === "ready" ? "bg-ok" : "bg-err")} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-fg">{c.name}</span>
          <span className="block truncate text-xs text-muted">{c.title}</span>
        </span>
        {warn && <span className="rounded-full bg-warn px-1.5 text-[11px] font-semibold text-bg tabular-nums" aria-label={label}>{n}</span>}
      </Link>
      {warn && (
        <>
          <div className="flex items-center gap-1.5 px-2 pt-1.5 pb-0.5 text-xs font-semibold text-warn"><span aria-hidden className="size-1.5 rounded-full bg-warn" />{label}</div>
          <ul className="grid gap-0.5">
            {nav.attention.slice(0, 3).map((a) => (
              <li key={`${a.kind}-${a.id}`}>
                <Link href={a.open} onClick={onNavigate} className="block rounded-xl px-2 py-1.5 hover:bg-raised">
                  <span className="block truncate text-sm font-medium text-fg">{a.title}</span>
                  <span className="line-clamp-2 text-xs text-muted">{a.why}</span>
                </Link>
              </li>
            ))}
          </ul>
          {n > Math.min(3, nav.attention.length) && <Link href="/work" onClick={onNavigate} className="block px-2 pt-0.5 text-xs text-muted underline underline-offset-4">See all {n}</Link>}
          <Link href={href} onClick={onNavigate} className="mt-1 flex h-8 items-center justify-center rounded-full bg-fg text-xs font-medium text-bg">Talk to {c.name}</Link>
        </>
      )}
    </section>
  );
}

function subscribeSidebar(cb: () => void) {
  window.addEventListener("wf-sidebar", cb);
  window.addEventListener("storage", cb);
  return () => { window.removeEventListener("wf-sidebar", cb); window.removeEventListener("storage", cb); };
}

export function Sidebar({ initial, children }: { initial: NavState; children: ReactNode }) {
  const { data } = usePoll<NavState>("/api/nav", 8000);
  const nav = data ?? initial;
  const collapsed = useSyncExternalStore(subscribeSidebar, () => localStorage.getItem("wf.sidebar") === "collapsed", () => false);
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const path = usePathname();
  const toggle = () => { localStorage.setItem("wf.sidebar", collapsed ? "open" : "collapsed"); window.dispatchEvent(new Event("wf-sidebar")); };
  const menuOpen = useSyncExternalStore(subscribeSidebar, () => localStorage.getItem("wf.menu") === "open", () => false);
  const toggleMenu = () => { localStorage.setItem("wf.menu", menuOpen ? "closed" : "open"); window.dispatchEvent(new Event("wf-sidebar")); };
  const close = () => setOpen(false);
  // The tab title carries the count too, so it shows even when Workforce is in the background.
  // Next sets the title after navigation and streamed metadata, so re-apply it whenever it changes.
  useEffect(() => {
    const n = nav.needsYou;
    const apply = () => {
      const base = document.title.replace(/^\(\d+\) /, "");
      const want = n ? `(${n}) ${base}` : base;
      if (document.title !== want) document.title = want;
    };
    apply();
    const obs = new MutationObserver(apply);
    obs.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => obs.disconnect();
  }, [nav.needsYou]);

  const groups = new Map<string, NavState["employees"]>();
  // The coordinator is pinned above the org, not listed in a department.
  const team = nav.employees.filter((e) => e.id !== nav.coordinator?.id);
  for (const e of team) {
    const k = e.departmentName ?? "Team";
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }

  const body = (isCollapsed: boolean) => (
    <div className="flex h-full flex-col">
      <div className={cx("flex h-14 items-center gap-2 px-4", isCollapsed && "justify-center px-0")}>
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight" onClick={close}>
          <Logo />
          {!isCollapsed && <span>Workforce</span>}
        </Link>
        {!isCollapsed && <button onClick={toggle} className="ml-auto hidden rounded-full p-1.5 text-muted hover:bg-raised hover:text-fg md:block" aria-label="Collapse sidebar"><IconPanel /></button>}
      </div>
      <div className="px-3 pb-2">
        <Link href="/" onClick={close} className={cx("flex h-9 items-center gap-2 rounded-full border border-line px-3 text-sm font-medium hover:bg-raised", isCollapsed && "justify-center px-0")} title="New request">
          <IconPlus size={16} />{!isCollapsed && "New request"}
        </Link>
      </div>
      {/* One scroll area: the Chief of Staff, the menu and the team. */}
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto pb-3">
      <Coordinator nav={nav} collapsed={isCollapsed} onNavigate={close} />
      {isCollapsed ? (
        <nav aria-label="Main" className="grid gap-0.5 px-3">
          <Item href="/" icon={<IconHome />} label="Home" collapsed onNavigate={close} />
          <Item href="/work" icon={<IconWork />} label="Work" collapsed onNavigate={close} />
          <Item href="/company" icon={<IconOrg />} label="Company" collapsed onNavigate={close} />
          <Item href="/dashboard" icon={<IconChart />} label="Dashboard" collapsed onNavigate={close} />
          <Item href="/jobs" icon={<IconClock />} label="Jobs" collapsed onNavigate={close} />
          <Item href="/activity" icon={<IconActivity />} label="Activity" collapsed onNavigate={close} />
        </nav>
      ) : (
        <nav aria-label="Main" className="px-3">
          <button onClick={toggleMenu} aria-expanded={menuOpen}
            className="flex h-9 w-full items-center gap-3 rounded-full px-3 text-sm text-muted hover:bg-raised/60 hover:text-fg">
            <IconMenu /><span>Workspace</span>
            <span className={cx("ml-auto transition-transform", menuOpen ? "" : "-rotate-90")}><IconChevron size={14} /></span>
          </button>
          {menuOpen && (
            <div className="mt-0.5 grid gap-0.5 pl-3">
              <Item href="/" icon={<IconHome />} label="Home" collapsed={false} onNavigate={close} />
              <Item href="/work" icon={<IconWork />} label="Work" collapsed={false} onNavigate={close} />
              <Item href="/company" icon={<IconOrg />} label="Company" collapsed={false} onNavigate={close} />
              <Item href="/dashboard" icon={<IconChart />} label="Dashboard" collapsed={false} onNavigate={close} />
              <Item href="/jobs" icon={<IconClock />} label="Jobs" collapsed={false} onNavigate={close} />
              <Item href="/activity" icon={<IconActivity />} label="Activity" collapsed={false} onNavigate={close} />
            </div>
          )}
        </nav>
      )}
      <div className="mt-4 px-3">
        {!isCollapsed && team.length > 0 && <div className="px-3 pb-1 text-[11px] font-medium tracking-wide text-faint uppercase">Team</div>}
        {[...groups.entries()].map(([dept, people]) => (
          <div key={dept} className="mb-2">
            {!isCollapsed && groups.size > 1 && <div className="px-3 pt-1 pb-0.5 text-[11px] text-faint">{dept}</div>}
            {people.map((e) => {
              const active = path === `/employees/${e.id}`;
              return (
                <Link key={e.id} href={`/employees/${e.id}`} onClick={close} title={`${e.name} · ${e.title}`}
                  className={cx("flex h-9 items-center gap-2.5 rounded-full px-2 text-sm", active ? "bg-raised text-fg" : "text-muted hover:bg-raised/60 hover:text-fg", isCollapsed && "justify-center px-0")}>
                  <span className="relative">
                    <Avatar name={e.name} size={24} />
                    <span className={cx("absolute -right-0.5 -bottom-0.5 size-2 rounded-full border-2 border-surface", e.working ? "bg-warn" : e.status === "ready" ? "bg-ok" : e.status === "provisioning" ? "bg-warn" : "bg-err")} aria-label={e.working ? "working" : e.status} />
                  </span>
                  {!isCollapsed && <span className="min-w-0 truncate"><span className="text-fg">{e.name}</span> <span className="text-xs text-faint">{e.title}</span></span>}
                </Link>
              );
            })}
          </div>
        ))}
        {nav.employees.length === 0 && !isCollapsed && <p className="px-3 text-xs text-faint">No employees yet.</p>}
      </div>
      </div>
      <div className={cx("flex items-center gap-1 border-t border-line p-3", isCollapsed && "flex-col")}>
        {isCollapsed && <button onClick={toggle} className="rounded-full p-2 text-muted hover:bg-raised hover:text-fg" aria-label="Expand sidebar"><IconPanel /></button>}
        <Link href="/settings" onClick={close} title="Settings" className={cx("flex min-w-0 flex-1 items-center gap-2 rounded-full px-2 py-1.5 text-sm text-muted hover:bg-raised hover:text-fg", isCollapsed && "justify-center px-2")}>
          <IconSettings />{!isCollapsed && <span className="truncate">{nav.company.name || "Settings"}</span>}
        </Link>
        <button title="Sign out" aria-label="Sign out" className="rounded-full p-2 text-muted hover:bg-raised hover:text-fg"
          onClick={async () => { await apiFetch("/api/auth/logout", { method: "POST", body: {} }).catch(() => undefined); router.replace("/login"); }}>
          <IconLogout />
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen">
      <aside className={cx("sticky top-0 hidden h-screen shrink-0 border-r border-line bg-surface transition-[width] md:block", collapsed ? "w-[68px]" : "w-[260px]")}>{body(collapsed)}</aside>
      {open && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <button className="absolute inset-0 bg-black/60" aria-label="Close navigation" onClick={close} />
          <aside className="absolute inset-y-0 left-0 w-[280px] border-r border-line bg-surface">{body(false)}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="sticky top-0 z-30 flex h-12 items-center gap-3 border-b border-line bg-bg/90 px-3 backdrop-blur md:hidden">
          <button onClick={() => setOpen(true)} className="rounded-full p-2 text-muted hover:bg-raised hover:text-fg" aria-label="Open navigation"><IconMenu /></button>
          <Link href="/" className="flex items-center gap-2 text-sm font-semibold"><Logo size={18} />Workforce</Link>
          {nav.needsYou > 0 && <Link href="/work" className="ml-auto rounded-full bg-warn px-2 py-0.5 text-xs font-semibold text-bg">{nav.needsYou} need you</Link>}
        </div>
        {children}
      </div>
    </div>
  );
}
