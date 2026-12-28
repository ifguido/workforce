"use client";
import { usePoll } from "./client-api";
import { Badge, ErrorNote, Mono } from "./ui";
import type { ComputerAccess } from "@/domain/types";

export function useComputerAccess() {
  return usePoll<ComputerAccess>("/api/computer", 15000);
}

/** Settings: is computer access on, and is the founder's computer connected. Read from the Gateway. */
export function ComputerAccessPanel() {
  const { data, error } = useComputerAccess();
  return (
    <div className="grid gap-3 text-sm">
      <ErrorNote error={error} />
      {data && (
        <dl className="grid grid-cols-[180px_1fr] gap-y-1.5">
          <dt className="text-muted">Status</dt>
          <dd>{data.enabled ? <Badge tone={data.connected ? "ok" : "warn"}>{data.connected ? "on · connected" : "on · not connected"}</Badge> : <Badge tone="fg">off</Badge>}</dd>
          {data.enabled && <><dt className="text-muted">Runs on</dt><dd><Mono>{data.nodeName ?? "—"}</Mono>{data.platform ? <span className="text-muted"> · {data.platform}</span> : null}</dd></>}
        </dl>
      )}
      {data?.enabled ? (
        <p className="text-muted">
          Employees can run shell commands on this computer with their <Mono>exec</Mono> tool, as your user and without confirmation, to read code, search files and run what you ask them to.
          Their instructions tell them not to change anything unless you asked. Every command and its output show up in the conversation or task where it ran.
          The Gateway itself cannot run commands. To turn it off: <code className="font-mono text-xs">./scripts/disable-computer-access.sh</code>
        </p>
      ) : (
        <p className="text-muted">
          Off: employees cannot run commands or read files on this computer. To let them work like they had your terminal (read a repo, run git, search code), run <code className="font-mono text-xs">./scripts/enable-computer-access.sh</code> once on this computer.
        </p>
      )}
      {data?.detail && data.enabled && <p className="text-warn">{data.detail}</p>}
    </div>
  );
}
