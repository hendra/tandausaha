import { AsyncLocalStorage } from "node:async_hooks";
import pg from "pg";
import { config } from "../config.js";
import { buildPgSslConfig } from "./ssl.js";

const { Pool } = pg;

export type DbClient = pg.Pool | pg.PoolClient;

let _pool: pg.Pool | null = null;
const requestPoolStore = new AsyncLocalStorage<{ pool: pg.Pool | null }>();

function createPool(max = 10): pg.Pool {
  return new Pool({
    connectionString: config.databaseUrl,
    ssl: buildPgSslConfig(),
    max,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
  });
}

export function getPool(): pg.Pool {
  const reqCtx = requestPoolStore.getStore();
  if (reqCtx) {
    if (!reqCtx.pool) reqCtx.pool = createPool(3);
    return reqCtx.pool;
  }
  if (_pool) return _pool;
  _pool = createPool(10);
  return _pool;
}

export async function runWithRequestPool<T>(
  fn: () => Promise<T>,
  onDone?: (pool: pg.Pool) => void,
): Promise<T> {
  const holder: { pool: pg.Pool | null } = { pool: null };
  try {
    return await requestPoolStore.run(holder, fn);
  } finally {
    if (holder.pool) {
      if (onDone) onDone(holder.pool);
      else await holder.pool.end().catch(() => {});
    }
  }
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
