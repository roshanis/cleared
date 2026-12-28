import { decisionForRun, type Db } from "./store";

/**
 * One row per review run, with the human decision if any. Stable ids let an
 * auditor tell apart documents with the same title, reruns of one version
 * and officers with the same name; dispositions and coverage show what the
 * officer actually ruled on. New columns go at the end so existing column
 * positions do not move.
 */
export function auditRows(db: Db) {
  return db.runs
    .slice()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((run) => {
      const document = db.documents.find((d) => d.id === run.documentId);
      const version = db.versions.find((v) => v.id === run.versionId);
      const decision = decisionForRun(db, run.id);
      const findings = run.result?.findings ?? [];
      const provenance = run.result?.provenance;
      return {
        document: document?.title ?? run.documentId,
        author: document?.author ?? "",
        version: version?.number ?? "",
        version_author: version?.author ?? document?.author ?? "",
        submitted_at: run.createdAt,
        reviewer: run.reviewer,
        rubric_version: run.rubricVersion,
        jurisdictions: run.jurisdictions?.join(" ") ?? "US",
        jurisdiction_verdicts:
          run.result?.jurisdictionVerdicts
            ?.map((v) => `${v.jurisdiction}:${v.verdict}`)
            .join(" ") ?? "",
        status: run.status,
        agent_verdict: run.result?.verdict ?? "",
        findings: run.result ? findings.length : "",
        finding_criteria: findings.map((f) => f.criterionId).join(" "),
        officer: decision?.officer ?? "",
        decision: decision?.action ?? "",
        decision_note: decision?.note ?? "",
        decided_at: decision?.createdAt ?? "",
        document_id: run.documentId,
        version_id: run.versionId,
        run_id: run.id,
        author_id: document?.authorId ?? "",
        submitted_by_id: run.actorId ?? "",
        decision_id: decision?.id ?? "",
        officer_id: decision?.actorId ?? "",
        // "index:criterion:accept|dismiss" per finding, in finding order.
        finding_dispositions:
          decision?.overrides
            .slice()
            .sort((a, b) => a.findingIndex - b.findingIndex)
            .map((o) => `${o.findingIndex}:${findings[o.findingIndex]?.criterionId ?? "?"}:${o.action}`)
            .join(" ") ?? "",
        coverage:
          run.result?.coverage?.map((c) => `${c.criterionId}:${c.status}`).join(" ") ??
          (run.result ? "not recorded" : ""),
        model_provider: provenance?.provider ?? "",
        model_id: provenance?.modelId ?? "",
        prompt_hash: provenance?.promptHash ?? "",
      };
    });
}
