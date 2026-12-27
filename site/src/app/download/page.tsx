import type { Metadata } from "next";
import Link from "next/link";
import { Footer, Header, MAC_DMG, REPO, RELEASES, VERSION, WIN_EXE } from "@/components/site";
import { CopyCommand } from "./copy";

export const metadata: Metadata = { title: "Download · Workforce", description: "Install Workforce on your Mac, or with one command on any machine with Docker." };

export default function DownloadPage() {
  return (
    <>
      <Header />
      <main className="mx-auto max-w-[1000px] px-5 py-16">
        <h1 className="text-4xl font-semibold tracking-tight">Install Workforce</h1>
        <p className="mt-3 max-w-2xl text-muted">Everything runs on your machine: the OpenClaw runtime, your employees and their memory. You connect your own AI provider inside the app.</p>

        <div className="mt-10 grid gap-4 md:grid-cols-2">
          <section className="rounded-3xl border border-line bg-surface p-6">
            <h2 className="text-xl font-semibold">Mac app</h2>
            <p className="mt-1 text-sm text-muted">Apple Silicon (M1 or newer), macOS 13+. One download, nothing else to install.</p>
            <a href={MAC_DMG} className="mt-5 inline-flex h-11 items-center rounded-full bg-fg px-5 font-medium text-bg hover:opacity-90">Download for Mac (.dmg, 330 MB)</a>
            <p className="mt-2 text-xs text-faint">Version {VERSION} · <a href={RELEASES} className="underline hover:text-fg" target="_blank" rel="noopener noreferrer">release notes</a></p>
            <details className="mt-5 text-sm text-muted">
              <summary className="cursor-pointer text-fg">First launch on macOS</summary>
              <p className="mt-2">The app is not notarized by Apple yet, so macOS blocks the first launch. Open it once, then go to <b className="text-fg">System Settings → Privacy &amp; Security</b> and choose <b className="text-fg">Open Anyway</b>. On macOS 14 you can also right-click the app and choose Open.</p>
            </details>
          </section>
          <section className="rounded-3xl border border-line bg-surface p-6">
            <h2 className="text-xl font-semibold">Windows <span className="ml-1 rounded-full border border-line px-2 py-0.5 align-middle text-xs font-normal text-muted">preview</span></h2>
            <p className="mt-1 text-sm text-muted">Windows 10/11, x64. The installer is built automatically but has not been tested on a real Windows machine yet.</p>
            <a href={WIN_EXE} className="mt-5 inline-flex h-11 items-center rounded-full border border-line px-5 font-medium hover:bg-raised">Download for Windows (.exe, 297 MB)</a>
            <p className="mt-5 text-sm text-muted">SmartScreen may warn that the publisher is unknown: choose <b className="text-fg">More info → Run anyway</b>.</p>
          </section>
        </div>

        <section className="mt-4 rounded-3xl border border-line bg-surface p-6">
          <h2 className="text-xl font-semibold">Linux, servers or Docker</h2>
          <p className="mt-1 text-sm text-muted">Needs Docker with Compose v2, git, openssl and python3. Installs into <code className="font-mono text-xs">~/workforce</code> and serves the app on <code className="font-mono text-xs">127.0.0.1:3000</code>.</p>
          <CopyCommand command="curl -fsSL https://raw.githubusercontent.com/ifguido/workforce/main/install.sh | bash" />
          <p className="mt-3 text-xs text-faint">Read the script first if you prefer: <a className="underline underline-offset-4" href={`${REPO}/blob/main/install.sh`} target="_blank" rel="noopener noreferrer">install.sh</a>. It never asks for your AI key; you add it in the app.</p>
        </section>

        <section className="mt-12">
          <h2 className="text-xl font-semibold">After installing</h2>
          <ol className="mt-4 grid gap-3 text-sm text-muted">
            <li><b className="text-fg">1.</b> Choose a password for this computer.</li>
            <li><b className="text-fg">2.</b> Create your company: start from a template or <Link href="/build/" className="underline underline-offset-4">import the file you designed here</Link>.</li>
            <li><b className="text-fg">3.</b> Connect your AI: paste an API key from OpenAI, Anthropic, OpenRouter or Google.</li>
            <li><b className="text-fg">4.</b> Hire. Each person becomes a persistent OpenClaw agent. Then give the Chief of Staff your first goal.</li>
          </ol>
        </section>
      </main>
      <Footer />
    </>
  );
}
