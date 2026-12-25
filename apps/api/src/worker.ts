import { app } from "./app.js";
import { runWithRequestPool } from "./db/pool.js";

// Cloudflare Workers entrypoint (Hono app is runtime-agnostic).
export default {
  async fetch(
    request: Request,
    env: Record<string, unknown>,
    ctx: { waitUntil(promise: Promise<unknown>): void },
  ): Promise<Response> {
    for (const [key, value] of Object.entries(env)) {
      if (typeof value === "string") {
        process.env[key] = value;
      }
    }
    const hd = env.HYPERDRIVE as { connectionString?: string } | undefined;
    if (hd?.connectionString) {
      process.env.DATABASE_URL = hd.connectionString;
      process.env.DATABASE_SSL = "false";
    }
    return runWithRequestPool(
      () => Promise.resolve(app.fetch(request, env as any, ctx as any)),
      (pool) => ctx.waitUntil(pool.end().catch(() => {})),
    );
  },
};
