"use client";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

// Model output is untrusted. Without rehype-raw, react-markdown escapes raw HTML (shown as
// literal text, never interpreted or silently dropped);
// links are restricted to http(s)/mailto and images are not loaded (no tracking pixels).
const SAFE = /^(https?:|mailto:)/i;

// Employees end replies with ```workforce JSON blocks for Workforce to act on. Show one line,
// not the JSON. Parsed as data only; React escapes every string.
function workforceLabel(raw: string): string {
  try {
    const b = JSON.parse(raw) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    const n = (v: unknown) => (Array.isArray(v) ? v.length : 0);
    switch (b.type) {
      case "resume": return `Asked Workforce to restart ${n(b.tasks)} blocked task${n(b.tasks) === 1 ? "" : "s"}`;
      case "proposal": return `Proposal: ${str(b.title)}`;
      case "deliverable": return `${b.status === "blocked" ? "Blocked" : "Delivered"}: ${str(b.summary)}`;
      case "plan": return `Plan: ${n(b.tasks)} task${n(b.tasks) === 1 ? "" : "s"}`;
      case "triage": return `Triage: ${str(b.recommendation)} (${str(b.priority)} priority)`;
      default: return "Workforce block";
    }
  } catch {
    return "Workforce block (invalid)";
  }
}
const isWorkforce = (className: unknown) => typeof className === "string" && className.split(/\s+/).includes("language-workforce");

export function Markdown({ text }: { text: string }) {
  return (
    <div className="prose-wf break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) => (SAFE.test(url) ? url : "")}
        components={{
          a: ({ href, children }) =>
            href ? (
              <a href={href} target="_blank" rel="noopener noreferrer nofollow">{children}</a>
            ) : (
              <span>{children}</span>
            ),
          img: ({ alt }) => <span className="text-muted">[image: {alt || "untitled"}]</span>,
          pre: ({ node, children }) => {
            const c = node?.children?.[0];
            const cls = c && c.type === "element" ? c.properties?.className : undefined;
            return Array.isArray(cls) && cls.includes("language-workforce") ? <>{children}</> : <pre>{children}</pre>;
          },
          code: ({ className, children }) =>
            isWorkforce(className) ? (
              <span className="my-2 flex w-fit max-w-full items-center gap-2 rounded-full border border-line px-3 py-1 text-xs text-muted">
                <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-faint" />
                <span className="truncate">{workforceLabel(String(children))}</span>
              </span>
            ) : (
              <code className={className}>{children}</code>
            ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
