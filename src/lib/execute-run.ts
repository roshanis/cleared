import { runReview } from "@/agent/run";
import type { ReviewerKind } from "@/agent/run";
import type { ReviewResult } from "@/schema";
import { activeCredentialEnvName } from "@/agent/provider";
import { reviewErrorMessage } from "@/lib/review-error";
import { claimRunForReview, completeRun, failRun, getRun } from "@/lib/store";

export type ExecuteRunResult =
  | {
      status: "done";
      result: ReviewResult;
      reviewer: ReviewerKind;
      documentId: string;
    }
  | { status: "reviewing"; error: string }
  | { status: "error"; error: string }
  | { status: "missing" }
  | { status: "corrupt" };

export async function executeRun(runId: string): Promise<ExecuteRunResult> {
  const claimed = await claimRunForReview(runId);
  if (claimed.status === "missing") return { status: "missing" };
  if (claimed.status === "corrupt") return { status: "corrupt" };
  if (claimed.status === "reviewing") {
    return { status: "reviewing", error: "Review is already in progress." };
  }
  if (claimed.status === "done") {
    return {
      status: "done",
      result: claimed.run.result as ReviewResult,
      reviewer: claimed.run.reviewer,
      documentId: claimed.run.documentId,
    };
  }

  try {
    const result = await runReview(
      claimed.version.content,
      claimed.rubric,
      claimed.run.reviewer,
      claimed.run.jurisdictions ?? ["US"],
    );
    if (await completeRun(runId, result, claimed.run.claimedAt)) {
      return {
        status: "done",
        result,
        reviewer: claimed.run.reviewer,
        documentId: claimed.run.documentId,
      };
    }
    return lostClaim(runId);
  } catch (error) {
    const message = reviewErrorMessage(error, activeCredentialEnvName());
    if (await failRun(runId, message, claimed.run.claimedAt)) {
      return { status: "error", error: message };
    }
    return lostClaim(runId);
  }
}

/**
 * This attempt ran past the stale-claim window and another attempt took the
 * run over. Its own result was discarded; report whatever the run holds now.
 */
async function lostClaim(runId: string): Promise<ExecuteRunResult> {
  const run = await getRun(runId);
  if (!run) return { status: "missing" };
  if (run.status === "done" && run.result) {
    return { status: "done", result: run.result, reviewer: run.reviewer, documentId: run.documentId };
  }
  if (run.status === "error") return { status: "error", error: run.error ?? "The review could not complete." };
  return { status: "reviewing", error: "Another attempt took over this review. Its result will appear here." };
}
