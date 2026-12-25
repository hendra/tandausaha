import "dotenv/config";
import { pool } from "./pool.js";

async function main() {
  await pool.query(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
  console.log("Database direset. Jalankan migrasi dan seed ulang.");
  await pool.end();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
