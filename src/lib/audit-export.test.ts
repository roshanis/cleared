import { beforeEach, describe, expect, it } from "vitest";
import type { ReviewResult } from "@/schema";
import { auditRows } from "./audit-export";
import { addDecision, createSubmission, getDb, rerunVersion, resetStoreForTests, updateRun } from "./store";

const result: ReviewResult = {
  verdict: "fail",
  findings: [
    { criterionId: "C2", severity: "critical", quote: "guaranteed", explanation: "e", recommendation: "r" },
    { criterionId: "C4", severity: "major", quote: "password", explanation: "e", recommendation: "r" },
  ],
  summary: "s",
  coverage: [
    { criterionId: "C2", status: "finding", detail: "" },
    { criterionId: "C8", status: "unsupported", detail: "" },
  ],
  provenance: { reviewer: "model", provider: "huggingface", modelId: "Qwen/Qwen3-32B", promptHash: "abc123" },
};

beforeEach(async () => {
  await resetStoreForTests(false);
});

describe("auditRows", () => {
  it("tells apart same-titled documents, reruns and same-name officers", async () => {
    const a = await createSubmission({ title: "Letter", content: "a", author: "Sam", actorId: "usr_a", reviewer: "heuristic" });
    const b = await createSubmission({ title: "Letter", content: "b", author: "Sam", actorId: "usr_b", reviewer: "heuristic" });
    const rerun = await rerunVersion({ versionId: a.version.id, reviewer: "heuristic", actorId: "usr_a" });
    if (rerun.status !== "created") throw new Error("unreachable");
    for (const id of [a.run.id, b.run.id, rerun.run.id]) await updateRun(id, { status: "done", result });

    const decision = await addDecision({
      runId: rerun.run.id, officer: "Devon", actorId: "usr_officer_1", action: "approve", note: "ok",
      overrides: [{ findingIndex: 1, action: "accept" }, { findingIndex: 0, action: "dismiss" }],
      acknowledgedCoverageGaps: ["C8"],
    });
    if (decision.status !== "created") throw new Error(decision.status);

    const rows = auditRows(await getDb());
    expect(new Set(rows.map((r) => r.run_id)).size).toBe(3);
    expect(new Set(rows.map((r) => r.document_id)).size).toBe(2);
    const decided = rows.find((r) => r.run_id === rerun.run.id)!;
    expect(decided).toMatchObject({
      version_id: a.version.id,
      author_id: "usr_a",
      decision_id: decision.decision.id,
      officer_id: "usr_officer_1",
      finding_dispositions: "0:C2:dismiss 1:C4:accept",
      coverage: "C2:finding C8:unsupported",
      model_provider: "huggingface",
      model_id: "Qwen/Qwen3-32B",
      prompt_hash: "abc123",
    });
    expect(rows.find((r) => r.run_id === a.run.id)!.decision_id).toBe("");
  });
});
