import { describe, expect, it } from "vitest";
import { pgConnectionConfig } from "./postgres";

describe("pgConnectionConfig", () => {
  it("verifies certificates for a remote host", () => {
    expect(pgConnectionConfig("postgres://u:p@db.example.com/app", {}).ssl).toEqual({
      rejectUnauthorized: true,
    });
  });

  it("does not treat a remote URL that mentions localhost as local", () => {
    // The old check matched "localhost" anywhere in the string.
    const config = pgConnectionConfig("postgres://localhost:pw@db.example.com/localhost", {});
    expect(config.ssl).toEqual({ rejectUnauthorized: true });
  });

  it("ignores sslmode=no-verify and other URL TLS overrides", () => {
    const config = pgConnectionConfig(
      "postgres://u:p@db.example.com/app?sslmode=no-verify&application_name=cleared",
      {},
    );
    expect(config.ssl).toEqual({ rejectUnauthorized: true });
    expect(config.connectionString).not.toContain("sslmode");
    expect(config.connectionString).toContain("application_name=cleared");
  });

  it("skips TLS for loopback hosts and an explicit sslmode=disable", () => {
    expect(pgConnectionConfig("postgres://u@localhost/app", {}).ssl).toBe(false);
    expect(pgConnectionConfig("postgres://u@127.0.0.1:5432/app", {}).ssl).toBe(false);
    expect(pgConnectionConfig("postgres://u@db.internal/app?sslmode=disable", {}).ssl).toBe(false);
  });

  it("uses a private CA when one is configured", () => {
    const ca = "-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----";
    expect(pgConnectionConfig("postgres://u@db.example.com/app", { DATABASE_CA_CERT: ca }).ssl).toEqual({
      rejectUnauthorized: true,
      ca,
    });
  });

  it("only skips verification on an explicit opt-out", () => {
    expect(
      pgConnectionConfig("postgres://u@db.example.com/app", { DATABASE_SSL_ALLOW_UNVERIFIED: "1" }).ssl,
    ).toEqual({ rejectUnauthorized: false });
    expect(
      pgConnectionConfig("postgres://u@db.example.com/app", { DATABASE_SSL_ALLOW_UNVERIFIED: "true" }).ssl,
    ).toEqual({ rejectUnauthorized: true });
  });
});
