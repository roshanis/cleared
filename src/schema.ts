import { z } from "zod";

export const severities = ["critical", "major", "minor"] as const;

export const findingSchema = z.object({
  criterionId: z
    .string()
    .describe("Rubric criterion this finding maps to, e.g. C2"),
  severity: z.enum(severities),
  quote: z
    .string()
    .describe("Exact verbatim text from the document that triggered the finding"),
  explanation: z.string().describe("One or two sentences on why this violates the criterion"),
  recommendation: z.string().describe("Concrete fix the author can apply"),
  evidenceType: z.enum(["quote", "absence"]).optional(),
});

export const coverageSchema = z.object({
  criterionId: z.string(),
  status: z.enum(["checked", "finding", "not_applicable", "uncertain", "unsupported", "omitted"]),
  detail: z.string(),
});
export type Coverage = z.infer<typeof coverageSchema>;

export const verdicts = ["pass", "fail", "needs_human_review"] as const;

export const jurisdictionVerdictSchema = z.object({
  jurisdiction: z.string(),
  verdict: z.enum(verdicts),
});

export const judgeChallengeSchema = z.object({
  findingIndex: z.number().int().min(0),
  reason: z.string(),
});

export const judgeReportSchema = z.object({
  /** Whether the judge's recommended verdict matched the rule verdict. */
  verdictAgreed: z.boolean(),
  rationale: z.string(),
  challenges: z.array(judgeChallengeSchema),
});

/**
 * What produced a run, so an old result can be traced after OPENAI_MODEL,
 * MODEL_PROVIDER or a prompt file changes. Stored inside the result JSON, so
 * no driver migration; absent on runs from before it was recorded.
 */
export const provenanceSchema = z.object({
  reviewer: z.enum(["model", "heuristic"]),
  provider: z.enum(["openai", "huggingface", "compatible"]).optional(),
  modelId: z.string().optional(),
  /** sha256 of the reviewer and judge prompt files used, first 16 hex chars. */
  promptHash: z.string().optional(),
});
export type Provenance = z.infer<typeof provenanceSchema>;

export const reviewResultSchema = z.object({
  verdict: z.enum(verdicts),
  findings: z.array(findingSchema),
  summary: z
    .string()
    .describe("For the compliance officer: outcome first, then what needs their attention"),
  /** Per-market verdicts; absent on runs from before jurisdiction support. */
  jurisdictionVerdicts: z.array(jurisdictionVerdictSchema).optional(),
  /** Judge review of the review; absent on runs from before the judge. */
  judge: judgeReportSchema.optional(),
  /** Absent on historical runs; never infer coverage from zero findings. */
  coverage: z.array(coverageSchema).optional(),
  provenance: provenanceSchema.optional(),
});

export type JudgeReport = z.infer<typeof judgeReportSchema>;

export type JurisdictionVerdict = z.infer<typeof jurisdictionVerdictSchema>;

export type Finding = z.infer<typeof findingSchema>;
export type ReviewResult = z.infer<typeof reviewResultSchema>;
