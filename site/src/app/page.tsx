import Link from "next/link";
import { DEPARTMENTS, ROLES, TEMPLATES } from "@workforce/company";
import { Footer, Header, Logo, Pill, REPO } from "@/components/site";

const STEPS = [
  { n: "1", title: "Design your company", body: "Start from a SaaS, startup or agency template. Hire from 17 roles, move people around the org chart, set KPIs and decide who can ask whom for help." },
  { n: "2", title: "Install it in one click", body: "Download the Mac app, or run one command on any machine with Docker. Your employees live on your computer, in OpenClaw, with your own AI provider." },
  { n: "3", title: "Give goals, make the calls", body: "Tell the Chief of Staff what you want. A plan comes back, the right people do the work and ask each other, and you get the deliverables and the decisions." },
];

const HONEST = [
  { title: "No made-up numbers", body: "Every KPI names its data source. If it needs Stripe, PostHog or a CRM you have not connected, it says “no data” and tells you what is missing." },
  { title: "You stay the CEO", body: "Plans and proposals wait for your approval. Employees can never change their own permissions, budgets or reporting lines." },
  { title: "Every token accounted for", body: "Tokens and cost per employee, task and department come from the runtime itself, with a daily budget per person that pauses work when reached." },
  { title: "Safe by default", body: "No shell, no file access, no email sends, no posting. Employees can only message the colleagues you allowed, and every request is recorded." },
];

const LOOP = [
  { who: "Dana · Data", what: "“We cannot see trial-to-paid conversion: no billing or analytics source is connected.”", kind: "issue → Chief of Staff" },
  { who: "Theo · Engineering", what: "“Sales: the export endpoint rate-limits at 60/min. Don't promise real-time sync yet.”", kind: "advice → Oliver, Sales" },
  { who: "Alfred · Chief of Staff", what: "“Two proposals overlap. I recommend approving the baseline first; it unblocks both.”", kind: "triage → you" },
];

function HeroChart() {
  const leads = [
    { name: "Nora", title: "CTO" },
    { name: "Maya", title: "Product" },
    { name: "Sofia", title: "Marketing" },
    { name: "Oliver", title: "Sales" },
    { name: "Dana", title: "Data" },
  ];
  return (
    <figure aria-label="Example org chart: you, a Chief of Staff and five department leads" className="relative mx-auto mt-14 w-full max-w-[860px] rounded-[28px] border border-line bg-surface p-6 md:p-10">
      <div className="flex flex-col items-center">
        <div className="flex items-center gap-2.5 rounded-2xl border border-dashed border-line px-3 py-2"><span className="flex size-8 items-center justify-center rounded-full bg-fg text-[11px] font-semibold text-bg">You</span><span className="text-left"><span className="block text-sm font-semibold">You</span><span className="block text-xs text-muted">Founder &amp; CEO</span></span></div>
        <div className="h-6 w-px bg-line" />
        <div className="flex items-center gap-2.5 rounded-2xl border border-line bg-bg px-3 py-2"><span className="flex size-8 items-center justify-center rounded-full bg-raised text-[11px] font-semibold">A</span><span className="text-left"><span className="block text-sm font-semibold">Alfred</span><span className="block text-xs text-muted">Chief of Staff</span></span></div>
        <div className="h-6 w-px bg-line" />
        <div className="h-px w-[86%] bg-line" />
        <div className="grid w-full grid-cols-5 gap-2">
          {leads.map((l) => (
            <div key={l.name} className="flex flex-col items-center">
              <div className="h-5 w-px bg-line" />
              <div className="flex w-full items-center gap-2 rounded-2xl border border-line bg-bg px-2 py-2 md:px-3">
                <span className="hidden size-7 shrink-0 items-center justify-center rounded-full bg-raised text-[10px] font-semibold sm:flex">{l.name[0]}</span>
                <span className="min-w-0 text-left"><span className="block truncate text-xs font-semibold md:text-sm">{l.name}</span><span className="block truncate text-[11px] text-muted">{l.title}</span></span>
              </div>
            </div>
          ))}
        </div>
      </div>
      <figcaption className="mt-6 text-center text-xs text-faint">The SaaS template: 11 people in 7 departments. Every card is a persistent OpenClaw agent with its own memory.</figcaption>
    </figure>
  );
}

export default function Landing() {
  return (
    <>
      <Header />
      <main>
        <section className="mx-auto max-w-[1200px] px-5 pt-20 pb-16 text-center md:pt-28">
          <Pill><span className="size-1.5 rounded-full bg-ok" />Runs on your computer · bring your own AI</Pill>
          <h1 className="mx-auto mt-6 max-w-4xl text-[44px] leading-[1.05] font-semibold tracking-tight md:text-[72px]">Build your company with AI employees.</h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg text-muted">Design an org chart, hire a Chief of Staff and departments that work as real teams. They plan, delegate, ask each other for help and report back. You make the decisions.</p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <Link href="/build/" className="inline-flex h-12 items-center rounded-full bg-fg px-6 text-[15px] font-medium text-bg hover:opacity-90">Build your company</Link>
            <Link href="/download/" className="inline-flex h-12 items-center rounded-full border border-line px-6 text-[15px] font-medium hover:bg-surface">Download for Mac</Link>
          </div>
          <p className="mt-4 text-xs text-faint">Free to download. Your AI usage is billed by your provider, to you.</p>
          <HeroChart />
        </section>

        <section className="border-t border-line">
          <div className="mx-auto grid max-w-[1200px] gap-10 px-5 py-20 md:grid-cols-3">
            {STEPS.map((s) => (
              <div key={s.n}>
                <span className="flex size-8 items-center justify-center rounded-full border border-line text-sm font-semibold">{s.n}</span>
                <h2 className="mt-4 text-xl font-semibold tracking-tight">{s.title}</h2>
                <p className="mt-2 text-muted">{s.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto max-w-[1200px] px-5 py-20">
            <h2 className="max-w-2xl text-3xl font-semibold tracking-tight md:text-4xl">Every department works like a team.</h2>
            <p className="mt-3 max-w-2xl text-muted">Each role ships with a mission, a playbook, KPIs that say where their numbers come from, and the colleagues it can ask. Change any of it.</p>
            <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {DEPARTMENTS.map((d) => {
                const roles = ROLES.filter((r) => r.department === d.key);
                return (
                  <div key={d.key} className="rounded-2xl border border-line bg-surface p-5">
                    <h3 className="font-semibold">{d.name}</h3>
                    <p className="mt-1 text-sm text-muted">{d.description}</p>
                    <div className="mt-3 flex flex-wrap gap-1.5">{roles.map((r) => <span key={r.key} className="rounded-full bg-raised px-2.5 py-0.5 text-xs">{r.title}</span>)}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto grid max-w-[1200px] gap-12 px-5 py-20 lg:grid-cols-2">
            <div>
              <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">A company that tells you what it needs.</h2>
              <p className="mt-3 text-muted">Employees raise initiatives, feature requests and issues while they work, and leave advice for other teams. The Chief of Staff triages everything and brings you only the calls that matter. The data team says what the company cannot measure yet.</p>
              <p className="mt-6 text-xs text-faint">Examples of the kind of messages employees send. Real ones appear in your Work inbox.</p>
            </div>
            <ul className="grid gap-3">
              {LOOP.map((l) => (
                <li key={l.who} className="rounded-2xl border border-line bg-surface p-4">
                  <div className="flex items-center justify-between gap-2 text-xs"><span className="font-medium">{l.who}</span><span className="text-faint">{l.kind}</span></div>
                  <p className="mt-2 text-sm text-muted">{l.what}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto max-w-[1200px] px-5 py-20">
            <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">Honest by design.</h2>
            <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {HONEST.map((h) => (
                <div key={h.title} className="rounded-2xl border border-line bg-surface p-5">
                  <h3 className="font-semibold">{h.title}</h3>
                  <p className="mt-2 text-sm text-muted">{h.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto max-w-[900px] px-5 py-20">
            <h2 className="text-3xl font-semibold tracking-tight">Questions</h2>
            <dl className="mt-8 grid gap-6">
              {[
                ["What do I need?", "A Mac with Apple Silicon for the app, or any Linux or macOS machine with Docker. And an AI provider: an API key from OpenAI, Anthropic, OpenRouter or Google, or a ChatGPT or Claude subscription signed in through OpenClaw (Docker install)."],
                ["Where does my company live?", "On your computer. Employees, conversations, tasks and deliverables are stored locally by OpenClaw and Workforce. The website builder runs in your browser and sends nothing anywhere."],
                ["Is Windows supported?", "A Windows installer is built automatically, but it has not been tested on a real Windows machine yet. Treat it as a preview."],
                ["Can employees use Telegram or Slack?", "Not yet in the app. OpenClaw supports these channels natively and wiring them into Workforce is next on the roadmap."],
                ["Can it run on a server?", "Yes, with the Docker install on any Linux server. One-click hosting is on the roadmap."],
                ["How many employees can I have?", `Up to 25 people in up to 15 departments. Templates start between 1 and ${Math.max(...TEMPLATES.map((t) => t.roles.length))} people.`],
              ].map(([q, a]) => (
                <div key={q} className="border-b border-line pb-6"><dt className="font-medium">{q}</dt><dd className="mt-2 text-muted">{a}</dd></div>
              ))}
            </dl>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto flex max-w-[1200px] flex-col items-center px-5 py-24 text-center">
            <Logo size={36} />
            <h2 className="mt-6 text-3xl font-semibold tracking-tight md:text-4xl">Your company is one org chart away.</h2>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link href="/build/" className="inline-flex h-12 items-center rounded-full bg-fg px-6 font-medium text-bg hover:opacity-90">Build your company</Link>
              <a href={REPO} target="_blank" rel="noopener noreferrer" className="inline-flex h-12 items-center rounded-full border border-line px-6 font-medium hover:bg-surface">View the source</a>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
