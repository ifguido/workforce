import Link from "next/link";
import type { ReactNode } from "react";

export const REPO = "https://github.com/ifguido/workforce";
export const RELEASES = `${REPO}/releases/latest`;
/** Keep in step with desktop/package.json "version"; file names come from desktop/electron-builder.yml. */
export const VERSION = "0.2.0";
export const MAC_DMG = `${REPO}/releases/download/v${VERSION}/Workforce-${VERSION}-mac-arm64.dmg`;
export const WIN_EXE = `${REPO}/releases/download/v${VERSION}/Workforce-Setup-${VERSION}-win-x64.exe`;

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="5" r="3" fill="currentColor" />
      <circle cx="5" cy="19" r="3" fill="currentColor" />
      <circle cx="19" cy="19" r="3" fill="currentColor" />
      <path d="M12 8v4M12 12H5v4M12 12h7v4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Header({ wide = false }: { wide?: boolean }) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur">
      <div className={`mx-auto flex h-14 items-center gap-6 px-5 ${wide ? "max-w-[1400px]" : "max-w-[1200px]"}`}>
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight"><Logo />Workforce</Link>
        <nav className="hidden items-center gap-5 text-sm text-muted sm:flex" aria-label="Main">
          <Link href="/build/" className="hover:text-fg">Build</Link>
          <Link href="/download/" className="hover:text-fg">Download</Link>
          <a href={REPO} className="hover:text-fg" target="_blank" rel="noopener noreferrer">GitHub</a>
        </nav>
        <Link href="/build/" className="ml-auto inline-flex h-9 items-center rounded-full bg-fg px-4 text-sm font-medium text-bg hover:opacity-90">Build your company</Link>
      </div>
    </header>
  );
}

export function Footer({ wide = false }: { wide?: boolean }) {
  return (
    <footer className="border-t border-line">
      <div className={`mx-auto flex flex-wrap items-center gap-4 px-5 py-8 text-sm text-muted ${wide ? "max-w-[1400px]" : "max-w-[1200px]"}`}>
        <span className="flex items-center gap-2 text-fg"><Logo size={18} />Workforce</span>
        <span>AI employees that run on your own computer, powered by OpenClaw.</span>
        <span className="ml-auto flex gap-4">
          <Link href="/build/" className="hover:text-fg">Build</Link>
          <Link href="/download/" className="hover:text-fg">Download</Link>
          <a href={REPO} className="hover:text-fg" target="_blank" rel="noopener noreferrer">Source</a>
        </span>
      </div>
    </footer>
  );
}

export function Pill({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-xs text-muted">{children}</span>;
}
