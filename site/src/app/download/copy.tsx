"use client";
import { useState } from "react";

export function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-4 flex items-center gap-2 rounded-2xl border border-line bg-bg p-2 pl-4">
      <code className="min-w-0 flex-1 overflow-x-auto font-mono text-xs whitespace-nowrap">{command}</code>
      <button onClick={async () => { await navigator.clipboard.writeText(command); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
        className="inline-flex h-8 shrink-0 items-center rounded-full border border-line px-3 text-xs hover:bg-raised">{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}
