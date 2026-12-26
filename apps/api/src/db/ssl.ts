import fs from "node:fs";
import type pg from "pg";
import { config } from "../config.js";

export type PgSslConfig = pg.ClientConfig["ssl"];

function isProductionEnv(): boolean {
  const nodeEnv = (process.env.NODE_ENV || "").toLowerCase();
  const appEnv = (process.env.APP_ENV || "").toLowerCase();
  return nodeEnv === "production" || appEnv === "production";
}

function urlDisablesTls(connectionString: string): boolean {
  try {
    const u = new URL(connectionString);
    const mode = (u.searchParams.get("sslmode") || "").toLowerCase();
    return mode === "disable" || mode === "allow";
  } catch {
    return /[?&]sslmode=(disable|allow)\b/i.test(connectionString);
  }
}

export function assertSafeDatabaseTls(connectionString: string = config.databaseUrl): void {
  if (!isProductionEnv()) return;
  if (!config.databaseSsl) {
    throw new Error("DATABASE_SSL must be true in production.");
  }
  if (urlDisablesTls(connectionString)) {
    throw new Error("DATABASE_URL sslmode must not disable TLS verification in production.");
  }
  const rejectUnauthorizedEnv = process.env.DATABASE_SSL_REJECT_UNAUTHORIZED?.trim().toLowerCase();
  if (rejectUnauthorizedEnv && ["0", "false", "no", "off"].includes(rejectUnauthorizedEnv)) {
    throw new Error("DATABASE_SSL_REJECT_UNAUTHORIZED=false is not allowed in production.");
  }
}

export function buildPgSslConfig(connectionString: string = config.databaseUrl): PgSslConfig {
  assertSafeDatabaseTls(connectionString);
  if (!config.databaseSsl) return undefined;

  const caFile = process.env.DATABASE_SSL_CA_FILE?.trim();
  const caInline = process.env.DATABASE_SSL_CA?.trim();
  const rejectUnauthorizedEnv = process.env.DATABASE_SSL_REJECT_UNAUTHORIZED?.trim().toLowerCase();
  const rejectUnauthorized = rejectUnauthorizedEnv
    ? !["0", "false", "no", "off"].includes(rejectUnauthorizedEnv)
    : true;

  const ca = caFile
    ? fs.readFileSync(caFile, "utf8")
    : caInline
      ? caInline.replace(/\\n/g, "\n")
      : undefined;

  return {
    rejectUnauthorized,
    ...(ca ? { ca } : {}),
  };
}
