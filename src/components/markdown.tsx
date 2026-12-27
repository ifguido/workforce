"use client";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

// Model output is untrusted. Without rehype-raw, react-markdown escapes raw HTML (shown as
// literal text, never interpreted or silently dropped);
// links are restricted to http(s)/mailto and images are not loaded (no tracking pixels).
const SAFE = /^(https?:|mailto:)/i;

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
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
