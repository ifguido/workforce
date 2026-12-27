import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { redact, redactDeep } from "@/server/security/redact";
import { mergeManagedBlock, renderManagedBlock, START, END } from "@/server/services/instructions";
import { Markdown } from "@/components/markdown";

describe("redaction", () => {
  it("removes secrets and personal data from logs/evidence", () => {
    const s = redact('Bearer abc.def token="sk-ant-oat01-xyz" user me@example.com eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig ' + "a".repeat(64));
    expect(s).not.toMatch(/sk-ant|me@example\.com|eyJhbGci|a{64}/);
    expect(redactDeep({ nested: { apiKey: "k", password: "p", ok: "fine" } })).toEqual({ nested: { apiKey: "[REDACTED]", password: "[REDACTED]", ok: "fine" } });
  });
});

describe("managed instructions", () => {
  const block = renderManagedBlock({ name: "Alfred", title: "Chief of Staff", mission: "Coordinate.", colleagues: [{ runtimeAgentId: "oliver", name: "Oliver", title: "Sales" }] });
  it("lists only allowlisted colleagues by agentId", () => {
    expect(block).toContain("agentId: `oliver`");
    expect(block.startsWith(START) && block.endsWith(END)).toBe(true);
  });
  it("preserves operator content outside the block and replaces only the block", () => {
    const merged = mergeManagedBlock("# Notes\nkeep me", block);
    const again = mergeManagedBlock(merged, block.replace("Coordinate.", "Coordinate better."));
    expect(again).toContain("keep me");
    expect(again).toContain("Coordinate better.");
    expect(again.split(START).length).toBe(2);
  });
});

describe("S10: markdown rendering", () => {
  it("never renders raw HTML, images or javascript: links", () => {
    const html = renderToStaticMarkup(createElement(Markdown, { text: '<script>alert(1)</script> <img src=x onerror=alert(1)>\n\nSee [x](javascript:alert(1)) ![p](https://t.example/p.gif) [ok](https://example.com)' }));
    expect(html).not.toMatch(/<script|<img|<iframe|href="javascript:/i);
    expect(html).toContain("&lt;script&gt;"); // shown as literal text, not silently dropped
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });
});
