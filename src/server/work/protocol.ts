// The work protocol: employees end turns with fenced ```workforce JSON blocks.
// Blocks are validated; anything invalid is reported, never guessed.
import { z } from "zod";

const s = (max: number) => z.string().trim().min(1).max(max);
const opt = (max: number) => z.string().trim().max(max).optional();

export const planBlock = z.object({
  type: z.literal("plan"),
  tasks: z.array(z.object({
    assignee: s(64),
    title: s(160),
    detail: s(2000),
    dependsOn: z.array(z.number().int().min(0).max(20)).max(6).default([]),
    /** Its result becomes what the whole team knows (read once, shared). */
    brief: z.boolean().optional(),
  })).min(1).max(8),
});

export const deliverableBlock = z.object({
  type: z.literal("deliverable"),
  task: s(64),
  status: z.enum(["done", "blocked"]),
  summary: s(400),
  reason: opt(800),
});

export const proposalBlock = z.object({
  type: z.literal("proposal"),
  kind: z.enum(["initiative", "feature_request", "issue", "recommendation"]),
  title: s(160),
  problem: s(1500),
  why: opt(1000),
  impact: opt(800),
  needs: z.array(z.object({ from: s(80), what: s(600) })).max(6).default([]),
  validation: opt(800),
  to: opt(64),
});

export const triageBlock = z.object({
  type: z.literal("triage"),
  proposal: s(64),
  priority: z.enum(["high", "medium", "low"]),
  recommendation: z.enum(["approve", "reject", "clarify"]),
  rationale: s(1200),
});

/** Coordinator only, when planning a founder's request it can do itself (a list, notes, a short answer): the reply is the result. */
export const answerBlock = z.object({
  type: z.literal("answer"),
  summary: s(400),
});

/** Coordinator only: re-run blocked tasks after the founder said what changed. */
export const resumeBlock = z.object({
  type: z.literal("resume"),
  tasks: z.array(z.object({ id: s(64), note: s(1200) })).min(1).max(12),
});

export const workBlock = z.discriminatedUnion("type", [planBlock, deliverableBlock, proposalBlock, triageBlock, resumeBlock, answerBlock]);
export type WorkBlock = z.infer<typeof workBlock>;
export type PlanBlock = z.infer<typeof planBlock>;
export type ProposalBlock = z.infer<typeof proposalBlock>;
export type ResumeBlock = z.infer<typeof resumeBlock>;
export type AnswerBlock = z.infer<typeof answerBlock>;

const FENCE = /```workforce[^\n]*\n([\s\S]*?)```/g;

export interface Extracted { blocks: WorkBlock[]; errors: string[]; body: string }

/** Pull validated blocks out of a reply; `body` is the reply without the blocks (the work itself). */
export function extractBlocks(text: string): Extracted {
  const blocks: WorkBlock[] = [];
  const errors: string[] = [];
  for (const m of text.matchAll(FENCE)) {
    let raw: unknown;
    try {
      raw = JSON.parse(m[1].trim());
    } catch {
      errors.push("A workforce block is not valid JSON");
      continue;
    }
    const r = workBlock.safeParse(raw);
    if (r.success) blocks.push(r.data);
    else errors.push(`Invalid workforce block: ${r.error.issues.slice(0, 3).map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
  }
  const body = text.replace(FENCE, "").replace(/\n{3,}/g, "\n\n").trim();
  return { blocks, errors, body };
}
