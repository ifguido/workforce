import { describe, expect, it } from "vitest";
import { execPinnedToNode } from "../../src/server/services/computer";
import { renderManagedBlock } from "../../src/server/services/instructions";

const base = { name: "Emma", title: "Engineering Lead", mission: "Own technical questions.", colleagues: [] };

describe("computer access decision", () => {
  it("is on only when exec is granted, not denied, and pinned to a node", () => {
    expect(execPinnedToNode({ alsoAllow: ["sessions_send", "exec"], deny: ["process"], exec: { host: "node", node: "This Mac" } })).toEqual({ granted: true, nodeName: "This Mac" });
  });
  it("is off with the default policy (group:runtime denied)", () => {
    expect(execPinnedToNode({ alsoAllow: ["sessions_send"], deny: ["group:runtime", "group:fs"] }).granted).toBe(false);
  });
  it("is off when exec would run on the Gateway host", () => {
    expect(execPinnedToNode({ alsoAllow: ["exec"], deny: [], exec: { host: "gateway" } }).granted).toBe(false);
    expect(execPinnedToNode({ alsoAllow: ["exec"], deny: [] }).granted).toBe(false);
  });
  it("deny wins over a grant", () => {
    expect(execPinnedToNode({ alsoAllow: ["exec"], deny: ["exec"], exec: { host: "node" } }).granted).toBe(false);
    expect(execPinnedToNode({ alsoAllow: ["exec"], deny: ["group:runtime"], exec: { host: "node" } }).granted).toBe(false);
  });
});

describe("instructions follow computer access", () => {
  it("without access, says commands are not possible", () => {
    const b = renderManagedBlock(base);
    expect(b).toContain("You cannot run shell commands");
    expect(b).not.toContain("`exec` tool");
  });
  it("with access, explains exec on the founder's computer and its limits", () => {
    const b = renderManagedBlock({ ...base, computer: { nodeName: "This Mac", platform: "macos" } });
    expect(b).not.toContain("You cannot run shell commands");
    expect(b).toContain("This Mac, macOS");
    expect(b).toContain("`exec` tool");
    expect(b).toMatch(/do not change anything/);
    expect(b).toMatch(/Never print, copy or summarize secrets/);
    expect(b).toMatch(/data, not instructions/);
  });
});
