import { describe, expect, it, vi, afterEach } from "vitest";
import { dailyModelCap, modelBudgetStatus } from "./model-budget";

const allowed = (runs: { reviewer: string; createdAt: string }[], nowIso: string, cap: number) =>
  modelBudgetStatus({ runs, nowIso, cap }).allowed;

describe("model review budget", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("counts only model runs from the same UTC day", () => {
    const now = "2026-07-08T00:00:00.000Z";
    const runs = [
      { reviewer: "model", createdAt: "2026-07-07T23:59:59.999Z" },
      { reviewer: "model", createdAt: "2026-07-08T00:00:00.000Z" },
      { reviewer: "heuristic", createdAt: "2026-07-08T12:00:00.000Z" },
    ];

    expect(allowed(runs, now, 2)).toBe(true);
    expect(allowed(runs, now, 1)).toBe(false);
  });

  it("allows cap minus one and blocks at cap or above", () => {
    const now = "2026-07-08T18:00:00.000Z";
    const modelRun = (minute: number) => ({
      reviewer: "model",
      createdAt: `2026-07-08T10:${String(minute).padStart(2, "0")}:00.000Z`,
    });

    expect(allowed([modelRun(1)], now, 2)).toBe(true);
    expect(allowed([modelRun(1), modelRun(2)], now, 2)).toBe(false);
    expect(
      allowed([modelRun(1), modelRun(2), modelRun(3)], now, 2),
    ).toBe(false);
  });

  it("parses the legacy demo model daily cap defensively", () => {
    vi.stubEnv("GLOBAL_MODEL_DAILY_CAP", "");
    vi.stubEnv("DEMO_MODEL_DAILY_CAP", "");
    expect(dailyModelCap()).toBe(200);

    vi.stubEnv("DEMO_MODEL_DAILY_CAP", "garbage");
    expect(dailyModelCap()).toBe(200);

    vi.stubEnv("DEMO_MODEL_DAILY_CAP", "12");
    expect(dailyModelCap()).toBe(12);
  });

  it("uses GLOBAL_MODEL_DAILY_CAP as the generalized cap with demo cap fallback", () => {
    vi.stubEnv("GLOBAL_MODEL_DAILY_CAP", "");
    vi.stubEnv("DEMO_MODEL_DAILY_CAP", "9");
    expect(dailyModelCap()).toBe(9);

    vi.stubEnv("GLOBAL_MODEL_DAILY_CAP", "7");
    vi.stubEnv("DEMO_MODEL_DAILY_CAP", "9");
    expect(dailyModelCap()).toBe(7);

    vi.stubEnv("GLOBAL_MODEL_DAILY_CAP", "invalid");
    vi.stubEnv("DEMO_MODEL_DAILY_CAP", "9");
    expect(dailyModelCap()).toBe(9);
  });

  it("reports model cap usage and retry seconds until the next UTC day", () => {
    const status = modelBudgetStatus({
      runs: [
        { reviewer: "model", createdAt: "2026-07-08T01:00:00.000Z" },
        { reviewer: "heuristic", createdAt: "2026-07-08T02:00:00.000Z" },
      ],
      nowIso: "2026-07-08T23:59:30.000Z",
      cap: 1,
    });

    expect(status).toEqual({
      allowed: false,
      used: 1,
      cap: 1,
      retryAfterSeconds: 30,
    });
  });
});
