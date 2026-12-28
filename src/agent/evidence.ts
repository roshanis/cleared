import { quoteIsVerified } from "@/lib/quote-location";
import type { ReviewerFinding } from "./merge";
import type { JudgeOutput } from "./judge";

const UNVERIFIED =
  "The quoted passage was not found in the document as written. It may be misquoted or fabricated, so a human has to confirm it.";

/**
 * Deterministic evidence check, run on every review path. The model judge is
 * asked to catch misquotes, but a model's say-so is not verification: a quote
 * code cannot find in the document becomes a challenge, which drops the
 * finding to low confidence and routes it to a human under the gating rules.
 * Absence findings have no passage to find and are left alone.
 */
export function evidenceChallenges(
  document: string,
  findings: ReviewerFinding[],
): JudgeOutput["challenges"] {
  return findings.flatMap((finding, findingIndex) =>
    finding.evidenceType === "absence" || quoteIsVerified(document, finding.quote)
      ? []
      : [{ findingIndex, reason: UNVERIFIED }],
  );
}

/** Add code-found challenges to the judge's, one per finding. */
export function withEvidenceChallenges(
  judge: JudgeOutput,
  document: string,
  findings: ReviewerFinding[],
): JudgeOutput {
  const already = new Set(judge.challenges.map((c) => c.findingIndex));
  const added = evidenceChallenges(document, findings).filter((c) => !already.has(c.findingIndex));
  return added.length ? { ...judge, challenges: [...judge.challenges, ...added] } : judge;
}
