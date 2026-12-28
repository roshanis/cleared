import { afterEach, describe, expect, it, vi } from "vitest";
import { register } from "./instrumentation";

// Next only loads the hook from src/instrumentation.ts in a src/ project; the
// root copy it replaced was never called, so the guard never ran.
describe("instrumentation hook", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("refuses an unsafe production start", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEMO_AUTH", "1");
    vi.stubEnv("ALLOW_DEMO_DEPLOY", "");
    await expect(register()).rejects.toThrow(/ALLOW_DEMO_DEPLOY/);
  });
});
