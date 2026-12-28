import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "./test-database";

describe("testDatabaseUrl", () => {
  it("ignores the application database URLs", () => {
    expect(testDatabaseUrl({ DATABASE_URL: "postgres://app/db" })).toBeNull();
    expect(testDatabaseUrl({ POSTGRES_URL: "postgres://app/db" })).toBeNull();
  });

  it("returns a separate test database", () => {
    expect(
      testDatabaseUrl({ DATABASE_URL: "postgres://app/db", TEST_DATABASE_URL: "postgres://localhost/test" }),
    ).toBe("postgres://localhost/test");
  });

  it("refuses a test URL that is the application database", () => {
    expect(() =>
      testDatabaseUrl({ DATABASE_URL: "postgres://app/db", TEST_DATABASE_URL: "postgres://app/db" }),
    ).toThrow(/application database/);
    expect(() =>
      testDatabaseUrl({ POSTGRES_URL: "postgres://app/db", TEST_DATABASE_URL: "postgres://app/db" }),
    ).toThrow(/application database/);
  });
});
