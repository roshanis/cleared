import { expect, test, type Browser } from "@playwright/test";
import { seat } from "./helpers";

/**
 * The path the product exists for, driven through the browser: an author
 * submits, an officer decides on the current run, an auditor exports the
 * record. Each persona gets its own browser context, as they would in life.
 */

const desk = (browser: Browser, persona: string) =>
  seat(browser, { width: 1280, height: 900, touch: false, persona });

// Unique per run, so a reused local server's earlier documents don't match.
const title = `Workflow check ${Date.now().toString(36)}`;
const content = [
  `Subject: ${title}`,
  "",
  "Dear client,",
  "",
  "Our Income Fund offers guaranteed returns of 12% every year, with no risk to your capital.",
  "",
  "Past performance is not a reliable indicator of future results.",
].join("\n");

test("submit, decide on the current run, then audit it", async ({ browser }) => {
  test.setTimeout(120_000);

  // Author: submit through the form and wait for the heuristic review.
  const author = await desk(browser, "maya");
  await author.goto("/submit");
  await author.getByLabel("Document title").fill(title);
  await author.getByLabel("Customer-facing text").fill(content);
  await author.getByRole("button", { name: "Review document" }).click();
  await expect(author.getByRole("heading", { name: "Your review is ready" })).toBeVisible({ timeout: 60_000 });
  await author.getByRole("link", { name: /Open review workspace/ }).click();
  await author.waitForURL(/\/documents\/[^/?]+\?run=/);
  const firstUrl = new URL(author.url());
  const documentId = firstUrl.pathname.split("/").pop()!;
  const firstRun = firstUrl.searchParams.get("run")!;

  // Officer opens the review in a tab...
  const officer = await desk(browser, "devon");
  await officer.goto(`/documents/${documentId}`);
  await expect(officer.getByRole("heading", { name: "Your decision" })).toBeVisible();

  // ...and before deciding, the author re-runs it, so that tab is stale.
  const origin = firstUrl.origin;
  const rerun = await author.request.post(`${origin}/api/runs/${firstRun}/rerun`, {
    headers: { Origin: origin, "Idempotency-Key": crypto.randomUUID() },
  });
  expect(rerun.ok()).toBe(true);
  const currentRun = (await rerun.json()).runId as string;
  expect(currentRun).not.toBe(firstRun);

  await officer.getByRole("button", { name: "Confirm all findings after review" }).click();
  await officer.getByLabel(/Decision note/).fill("Guarantee language has to go.");
  await officer.getByRole("button", { name: "Request changes" }).click();
  await expect(officer.getByRole("alert").filter({ hasText: "no longer current" })).toBeVisible();

  // On the current run the same decision goes through.
  await officer.goto(`/documents/${documentId}`);
  await officer.getByRole("button", { name: "Confirm all findings after review" }).click();
  await officer.getByLabel(/Decision note/).fill("Guarantee language has to go.");
  await officer.getByRole("button", { name: "Request changes" }).click();
  await expect(officer.getByText("by Devon Park").first()).toBeVisible();

  // Auditor: the export ties the decision to the exact run and findings.
  const auditor = await desk(browser, "sam");
  const csv = await (await auditor.request.get(`${origin}/api/export`)).text();
  const header = csv.split(/\r?\n/)[0].split(",");
  const row = csv.split(/\r?\n/).find((line) => line.includes(currentRun));
  expect(row, "current run is in the export").toBeTruthy();
  const cells = row!.split(",");
  const cell = (name: string) => cells[header.indexOf(name)];
  expect(cell("run_id")).toBe(currentRun);
  expect(cell("document_id")).toBe(documentId);
  expect(cell("decision")).toBe("reject");
  expect(cell("finding_dispositions")).toMatch(/^0:C\d+:accept/);
  const stale = csv.split(/\r?\n/).find((line) => line.includes(firstRun))!.split(",");
  expect(stale[header.indexOf("decision_id")]).toBe("");
});

test("an admin cannot decide a document they submitted", async ({ browser }) => {
  test.setTimeout(90_000);
  const admin = await desk(browser, "priya");
  await admin.goto("/submit");
  await admin.getByLabel("Document title").fill(`${title} (admin)`);
  await admin.getByLabel("Customer-facing text").fill(content);
  await admin.getByRole("button", { name: "Review document" }).click();
  await expect(admin.getByRole("heading", { name: "Your review is ready" })).toBeVisible({ timeout: 60_000 });
  await admin.getByRole("link", { name: /Open review workspace/ }).click();
  await admin.waitForURL(/\/documents\//);
  await expect(admin.getByText("another officer has to approve it")).toBeVisible();
  await expect(admin.getByRole("heading", { name: "Your decision" })).toHaveCount(0);
});
