import pg from "pg";
import { config } from "../config.js";

const { Pool } = pg;

export type DbClient = pg.Pool | pg.PoolClient;

let _pool: pg.Pool | null = null;

export function getPool(): pg.Pool {
  if (_pool) return _pool;
  _pool = new Pool({
    connectionString: config.databaseUrl,
    ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined,
    max: 10,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
  });
  return _pool;
}

// Backward-compatible export for existing code (`pool.query(...)` / imports).
export const pool = new Proxy({} as pg.Pool, {
  get(_target, prop) {
    const p = getPool() as any;
    const value = p[prop];
    return typeof value === "function" ? value.bind(p) : value;
  },
});

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
  client: DbClient = getPool(),
): Promise<pg.QueryResult<T>> {
  return client.query<T>(text, params);
}

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  if (_pool) {
    await _pool.end();
    _pool = null;
  }
}

// For tests / runtime injection
export function setPoolForTests(newPool: pg.Pool | null) {
  _pool = newPool;
}
