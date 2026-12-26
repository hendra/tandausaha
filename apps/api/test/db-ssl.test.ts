import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { buildPgSslConfig } from "../src/db/ssl.js";

const saved = { ...process.env };

beforeEach(() => {
  process.env = { ...saved };
  delete process.env.DATABASE_SSL_CA_FILE;
  delete process.env.DATABASE_SSL_CA;
  delete process.env.DATABASE_SSL_REJECT_UNAUTHORIZED;
});

afterEach(() => {
  process.env = { ...saved };
});

describe("buildPgSslConfig", () => {
  it("returns undefined when DATABASE_SSL is not enabled in non-production", () => {
    process.env.NODE_ENV = "development";
    process.env.DATABASE_SSL = "false";
    expect(buildPgSslConfig("postgresql://u:p@localhost:5432/db")).toBeUndefined();
  });

  it("fails closed in production when DATABASE_SSL is not enabled", () => {
    process.env.NODE_ENV = "production";
    process.env.DATABASE_SSL = "false";
    expect(() => buildPgSslConfig("postgresql://u:p@db.example:5432/db")).toThrow(/DATABASE_SSL must be true/);
  });

  it("fails closed in production when DATABASE_URL disables TLS", () => {
    process.env.NODE_ENV = "production";
    process.env.DATABASE_SSL = "true";
    expect(() => buildPgSslConfig("postgresql://u:p@db.example:5432/db?sslmode=disable")).toThrow(/sslmode/);
  });

  it("fails closed in production when certificate verification is disabled", () => {
    process.env.NODE_ENV = "production";
    process.env.DATABASE_SSL = "true";
    process.env.DATABASE_SSL_REJECT_UNAUTHORIZED = "false";
    expect(() => buildPgSslConfig("postgresql://u:p@db.example:5432/db?sslmode=require")).toThrow(/REJECT_UNAUTHORIZED/);
  });

  it("returns verified SSL config in production when TLS is enabled", () => {
    process.env.NODE_ENV = "production";
    process.env.DATABASE_SSL = "true";
    const cfg = buildPgSslConfig("postgresql://u:p@db.example:5432/db?sslmode=require") as any;
    expect(cfg.rejectUnauthorized).toBe(true);
  });
});
