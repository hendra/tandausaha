import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { runner } from "node-pg-migrate";
import { config } from "../config.js";
import { buildPgSslConfig } from "./ssl.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const direction = (process.argv[2] as "up" | "down") || "up";
  const client = new pg.Client({
    connectionString: config.databaseUrl,
    ssl: buildPgSslConfig(),
  });
  await client.connect();
  try {
    await runner({
      dbClient: client,
      direction,
      dir: path.resolve(__dirname, "../../migrations"),
      migrationsTable: "pgmigrations",
      singleTransaction: true,
    });
    console.log(`Migrations ${direction} complete.`);
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
