// Computer access: whether employees may run shell commands on the founder's computer.
// Read from the runtime, never assumed: it is on only when the Gateway policy grants
// `exec` AND pins it to a node host (ops/openclaw/computer-access.json5, applied by
// scripts/enable-computer-access.sh). Commands then run on that paired node, never in
// the Gateway itself.
import { runtime } from "../runtime/openclaw-adapter";
import type { ComputerAccess } from "../../domain/types";

export type { ComputerAccess };

type ToolsConfig = { alsoAllow?: unknown; allow?: unknown; deny?: unknown; exec?: { host?: unknown; node?: unknown } };
type NodeList = { nodes?: Array<{ nodeId?: string; displayName?: string; connected?: boolean; platform?: string }>; paired?: Array<{ nodeId?: string; displayName?: string; connected?: boolean; platform?: string }> };

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Pure decision from the Gateway's `tools` config (exported for tests). */
export function execPinnedToNode(tools: ToolsConfig | undefined): { granted: boolean; nodeName?: string } {
  if (!tools) return { granted: false };
  const deny = strings(tools.deny).map((x) => x.toLowerCase());
  if (deny.includes("exec") || deny.includes("bash") || deny.includes("group:runtime")) return { granted: false };
  const grants = [...strings(tools.alsoAllow), ...strings(tools.allow)].map((x) => x.toLowerCase());
  if (!grants.includes("exec") && !grants.includes("bash") && !grants.includes("group:runtime")) return { granted: false };
  if (tools.exec?.host !== "node") return { granted: false };
  return { granted: true, nodeName: typeof tools.exec.node === "string" ? tools.exec.node : undefined };
}

let cache: { at: number; value: ComputerAccess } | undefined;

export async function computerAccess(opts: { fresh?: boolean } = {}): Promise<ComputerAccess> {
  if (!opts.fresh && cache && Date.now() - cache.at < 30_000) return cache.value;
  const rt = runtime();
  const cfg = await rt.call<{ config?: { tools?: ToolsConfig } }>("config.get", {});
  const pin = execPinnedToNode(cfg.config?.tools);
  let value: ComputerAccess;
  if (!pin.granted) {
    value = { enabled: false, connected: false, detail: "Employees cannot run commands on this computer." };
  } else {
    const list = await rt.call<NodeList>("node.list", {}).catch(() => ({}) as NodeList);
    const nodes = [...(list.nodes ?? []), ...(list.paired ?? [])];
    const node = nodes.find((n) => n.displayName === pin.nodeName || n.nodeId === pin.nodeName);
    value = {
      enabled: true,
      nodeName: pin.nodeName,
      connected: Boolean(node?.connected),
      platform: node?.platform,
      detail: node ? (node.connected ? undefined : `${pin.nodeName} is not connected right now; commands will fail until it reconnects.`) : `${pin.nodeName ?? "The node host"} is not paired with the Gateway.`,
    };
  }
  cache = { at: Date.now(), value };
  return value;
}
