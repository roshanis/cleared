import { beforeEach, describe, expect, it } from "vitest";
import {
  addDecision,
  claimRunForReview,
  completeRun,
  failRun,
  isStaleClaim,
  createSubmission,
  emptyDb,
  getDb,
  inviteUser,
  publishRubric,
  publishedRubric,
  demoPersonaUsers,
  MixedStoreResetError,
  resetDemoData,
  rerunVersion,
  resetStoreForTests,
  reviewQueue,
  saveRubricDraft,
  setGoldenGate,
  updateRun,
} from "./store";
import { defaultRubricDraft } from "./rubric";
import { seedInto } from "./seed";
import type { ReviewResult } from "@/schema";

const failResult: ReviewResult = {
  verdict: "fail",
  findings: [
    {
      criterionId: "C2",
      severity: "critical",
      quote: "guaranteed returns",
      explanation: "e",
      recommendation: "r",
    },
  ],
  summary: "s",
};

beforeEach(async () => {
  await resetStoreForTests(false);
});

describe("store", () => {
  it("requires an explicit coverage acknowledgment before approving a zero-finding review", async () => {
    const { run } = await createSubmission({ title: "Incomplete", content: "Example", author: "Maya", reviewer: "heuristic" });
    await updateRun(run.id, { status: "done", result: { verdict: "needs_human_review", findings: [], summary: "Incomplete", coverage: [{ criterionId: "C8", status: "unsupported", detail: "Human review needed" }] } });
    const input = { runId: run.id, officer: "Devon", action: "approve" as const, overrides: [], note: "Checked supporting material manually." };
    expect((await addDecision(input)).status).toBe("invalid_overrides");
    expect((await addDecision({ ...input, acknowledgedCoverageGaps: ["C9"] })).status).toBe("invalid_overrides");
    const approved = await addDecision({ ...input, acknowledgedCoverageGaps: ["C8"] });
    expect(approved.status).toBe("created");
    if (approved.status === "created") expect(approved.decision.note).toContain("Coverage gaps explicitly acknowledged (not automatically resolved): C8");
  });

  it("allows requesting changes without representing coverage gaps as resolved", async () => {
    const { run } = await createSubmission({ title: "Incomplete", content: "Example", author: "Maya", reviewer: "heuristic" });
    await updateRun(run.id, { status: "done", result: { verdict: "needs_human_review", findings: [], summary: "Incomplete", coverage: [{ criterionId: "C8", status: "omitted", detail: "Human review needed" }] } });
    const rejected = await addDecision({ runId: run.id, officer: "Devon", action: "reject", overrides: [], note: "Please provide evidence for C8." });
    expect(rejected.status).toBe("created");
    if (rejected.status === "created") expect(rejected.decision.note).not.toContain("acknowledged");
  });
  it("seeds a published rubric on reset", async () => {
    const db = await getDb();
    expect(publishedRubric(db).version).toBe(1);
    expect(db.documents).toHaveLength(0);
  });

  it("submission → completed run → queue → decision lifecycle", async () => {
    const { document, run } = await createSubmission({
      title: "Test doc",
      content: "Some content",
      author: "Maya Chen",
      actorId: "usr_author",
      reviewer: "heuristic",
    });

    await updateRun(run.id, {
      status: "done",
      result: failResult,
      finishedAt: new Date().toISOString(),
    });

    let db = await getDb();
    let queue = reviewQueue(db);
    expect(queue).toHaveLength(1);
    expect(queue[0].document.id).toBe(document.id);

    const result = await addDecision({
      runId: run.id,
      officer: "Devon Park",
      actorId: "usr_officer",
      action: "reject",
      note: "Agreed with the agent.",
      overrides: [{ findingIndex: 0, action: "accept" }],
    });
    expect(result.status).toBe("created");
    if (result.status !== "created") throw new Error("unreachable");
    expect(result.decision.documentId).toBe(document.id);
    expect(run.actorId).toBe("usr_author");
    expect(result.decision.actorId).toBe("usr_officer");

    db = await getDb();
    expect(reviewQueue(db)).toHaveLength(0);
  });

  it("invites users idempotently for the same email and role", async () => {
    const first = await inviteUser({
      email: "Writer@Example.com",
      role: "author",
    });
    const second = await inviteUser({
      email: "writer@example.com",
      role: "author",
    });

    expect(first.status).toBe("created");
    expect(second.status).toBe("existing");
    expect(second.user).toEqual(first.user);
    expect(first.user).toMatchObject({
      email: "writer@example.com",
      role: "author",
      status: "invited",
      sessionGen: 0,
    });
  });

  it("resubmission adds a version to the same document", async () => {
    const first = await createSubmission({
      title: "Doc",
      content: "v1",
      author: "Maya Chen",
      reviewer: "heuristic",
    });
    const second = await createSubmission({
      title: "Doc",
      content: "v2",
      author: "Maya Chen",
      documentId: first.document.id,
      reviewer: "heuristic",
    });
    expect(second.document.id).toBe(first.document.id);
    expect(second.version.number).toBe(2);
  });

  it("rubric draft → gate → publish flow, publish requires a gate run", async () => {
    const draft = await saveRubricDraft(
      { ...defaultRubricDraft, failOn: ["critical"] },
      "Priya Nair",
    );
    expect(draft.version).toBe(2);
    expect(draft.publishedAt).toBeNull();

    // Publish before the gate has run is refused.
    expect(await publishRubric(draft.version)).toEqual({
      status: "unpublishable",
    });

    await setGoldenGate(draft.version, {
      ranAt: new Date().toISOString(),
      reviewer: "heuristic",
      pass: true,
      cases: [],
    });
    const published = await publishRubric(draft.version);
    expect(published.status).toBe("published");
    if (published.status === "published") {
      expect(published.rubric.publishedAt).not.toBeNull();
    }

    const db = await getDb();
    expect(publishedRubric(db).version).toBe(2);

    // Publishing a version below the live one is refused, not a silent no-op.
    const older = await saveRubricDraft(
      { ...defaultRubricDraft, failOn: ["critical"] },
      "Priya Nair",
    );
    await setGoldenGate(older.version, {
      ranAt: new Date().toISOString(),
      reviewer: "heuristic",
      pass: true,
      cases: [],
    });
    const newer = await publishRubric(older.version);
    expect(newer.status).toBe("published");
    expect(await publishRubric(draft.version)).toEqual({
      status: "superseded",
      activeVersion: older.version,
    });
  });

  it("resets dirty demo data back to the pristine seed inventory", async () => {
    const seedInventory = emptyDb();
    await seedInto(seedInventory, { demoData: true });

    await resetStoreForTests(true);
    const extra = await createSubmission({
      title: "One-off draft",
      content: "Ad hoc content",
      author: "Maya Chen",
      actorId: demoPersonaUsers[0].id,
      reviewer: "heuristic",
    });
    await saveRubricDraft(
      { ...defaultRubricDraft, failOn: ["critical"] },
      "Priya Nair",
    );

    let db = await getDb();
    expect(db.documents).toHaveLength(seedInventory.documents.length + 1);
    expect(db.rubrics.map((r) => r.version)).toEqual([1, 2]);

    const seeded = await resetDemoData();

    db = await getDb();
    expect(seeded).toEqual({
      documents: seedInventory.documents.length,
      decisions: seedInventory.decisions.length,
    });
    expect(db.documents).toHaveLength(seedInventory.documents.length);
    expect(db.documents.some((doc) => doc.id === extra.document.id)).toBe(false);
    expect(db.decisions).toHaveLength(seedInventory.decisions.length);
    expect(db.rubrics.map((r) => r.version)).toEqual([1]);
    expect(publishedRubric(db).version).toBe(1);
  });

  it("refuses a demo reset that would erase a real user's work", async () => {
    await resetStoreForTests(true);
    const real = await createSubmission({
      title: "Q3 fund letter",
      content: "Real customer content",
      author: "Real Author",
      actorId: "usr_real0001",
      reviewer: "heuristic",
    });
    const before = await getDb();

    await expect(resetDemoData()).rejects.toBeInstanceOf(MixedStoreResetError);

    const after = await getDb();
    expect(after.documents.some((d) => d.id === real.document.id)).toBe(true);
    expect(after.documents).toHaveLength(before.documents.length);
    expect(after.decisions).toHaveLength(before.decisions.length);
  });

  it("treats unattributed rows and rubrics by real admins as real work", async () => {
    await resetStoreForTests(true);
    await createSubmission({
      title: "Legacy row",
      content: "No actor id",
      author: "Maya Chen",
      reviewer: "heuristic",
    });
    await expect(resetDemoData()).rejects.toBeInstanceOf(MixedStoreResetError);

    await resetStoreForTests(true);
    await saveRubricDraft(defaultRubricDraft, "Real Admin");
    await expect(resetDemoData()).rejects.toBeInstanceOf(MixedStoreResetError);
  });

  it("refuses a decision on a run that a newer version or rerun has superseded", async () => {
    const decide = (runId: string) => addDecision({
      runId, officer: "Devon Park", actorId: "usr_officer", action: "approve",
      note: "ok", overrides: [{ findingIndex: 0, action: "dismiss" }],
    });
    const done = (runId: string) => updateRun(runId, { status: "done", result: failResult, finishedAt: new Date().toISOString() });

    const first = await createSubmission({ title: "Doc", content: "v1", author: "Maya", actorId: "usr_author", reviewer: "heuristic" });
    await done(first.run.id);

    // Stale tab after a rerun of the same version.
    const rerun = await rerunVersion({ versionId: first.version.id, reviewer: "heuristic", actorId: "usr_author" });
    if (rerun.status !== "created") throw new Error("unreachable");
    await done(rerun.run.id);
    const afterRerun = await decide(first.run.id);
    expect(afterRerun).toEqual({ status: "superseded", documentId: first.document.id, currentRunId: rerun.run.id });

    // Stale tab after a new version.
    const second = await createSubmission({ title: "Doc", content: "v2", author: "Maya", actorId: "usr_author", documentId: first.document.id, reviewer: "heuristic" });
    await done(second.run.id);
    expect((await decide(rerun.run.id)).status).toBe("superseded");

    expect((await decide(second.run.id)).status).toBe("created");
  });

  it("refuses a decision by the person who submitted the document", async () => {
    const { run } = await createSubmission({ title: "Own", content: "x", author: "Priya Nair", actorId: "usr_admin", reviewer: "heuristic" });
    await updateRun(run.id, { status: "done", result: failResult, finishedAt: new Date().toISOString() });
    const input = { runId: run.id, officer: "Priya Nair", action: "approve" as const, note: "fine", overrides: [{ findingIndex: 0, action: "dismiss" as const }] };
    expect((await addDecision({ ...input, actorId: "usr_admin" })).status).toBe("own_document");
    expect((await addDecision({ ...input, officer: "Devon Park", actorId: "usr_officer" })).status).toBe("created");
  });

  it("discards a late result from a claim that was reclaimed", async () => {
    const { run } = await createSubmission({ title: "Slow", content: "x", author: "Maya", actorId: "usr_author", reviewer: "heuristic" });
    const first = await claimRunForReview(run.id);
    if (first.status !== "claimed") throw new Error("unreachable");
    expect(isStaleClaim(first.run, Date.now() + 16 * 60 * 1000)).toBe(true);

    await new Promise((r) => setTimeout(r, 5));
    const second = await claimRunForReview(run.id, { staleAfterMs: 0 });
    if (second.status !== "claimed") throw new Error("unreachable");
    expect(second.run.claimedAt).not.toBe(first.run.claimedAt);

    // The first worker wakes up late, with either outcome: both are refused.
    expect(await completeRun(run.id, failResult, first.run.claimedAt)).toBeNull();
    expect(await failRun(run.id, "timeout", first.run.claimedAt)).toBeNull();
    expect((await getDb()).runs.find((r) => r.id === run.id)?.status).toBe("reviewing");

    const passResult: ReviewResult = { verdict: "pass", findings: [], summary: "ok" };
    expect((await completeRun(run.id, passResult, second.run.claimedAt))?.status).toBe("done");
    expect(await completeRun(run.id, failResult, second.run.claimedAt)).toBeNull();
    expect((await getDb()).runs.find((r) => r.id === run.id)?.result?.verdict).toBe("pass");
  });
});
