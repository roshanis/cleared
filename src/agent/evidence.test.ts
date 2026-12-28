import { describe, expect, it } from "vitest";
import { defaultRubricDraft } from "@/lib/rubric";
import { evidenceChallenges, withEvidenceChallenges } from "./evidence";
import { applyJudgeGating } from "./judge";
import type { ReviewerFinding } from "./merge";

const doc = "Dear client, past performance is not a guarantee. Returns may vary.";
const finding = (quote: string, over: Partial<ReviewerFinding> = {}): ReviewerFinding => ({
  criterionId: "C2",
  severity: "critical",
  quote,
  explanation: "e",
  recommendation: "r",
  ...over,
});

describe("evidenceChallenges", () => {
  it("accepts exact and lightly normalized quotes", () => {
    expect(evidenceChallenges(doc, [finding("Returns may vary."), finding("returns  MAY vary")])).toEqual([]);
  });

  it("challenges a quote that is not in the document", () => {
    const challenges = evidenceChallenges(doc, [finding("We guarantee 12% returns")]);
    expect(challenges).toHaveLength(1);
    expect(challenges[0].findingIndex).toBe(0);
  });

  it("challenges a near-match that drops a negation", () => {
    expect(evidenceChallenges(doc, [finding("past performance is a guarantee")])).toHaveLength(1);
  });

  it("leaves absence findings alone", () => {
    expect(evidenceChallenges(doc, [finding("", { evidenceType: "absence" })])).toEqual([]);
  });
});

describe("fabricated quote on the model path", () => {
  it("routes a fail-level finding the judge endorsed to human review", () => {
    const findings = [finding("We guarantee 12% returns every year")];
    // A model judge that missed the fabrication.
    const judge = { recommendedVerdict: "fail" as const, rationale: "Agreed.", challenges: [] };
    const gated = applyJudgeGating({
      findings,
      judge: withEvidenceChallenges(judge, doc, findings),
      rubric: defaultRubricDraft,
      jurisdictions: ["US"],
    });
    expect(gated.verdict).toBe("needs_human_review");
    expect(gated.findings[0].confidence).toBe("low");
    expect(gated.judge.challenges).toHaveLength(1);
  });
});
