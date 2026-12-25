import type { MiddlewareHandler } from "hono";
import { getClientIp } from "../lib/http.js";

type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

export function rateLimit(opts: {
  windowMs: number;
  max: number;
  keyPrefix: string;
}): MiddlewareHandler {
  return async (c, next) => {
    const ip = getClientIp(c);
    const key = `${opts.keyPrefix}:${ip}`;
    const now = Date.now();
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + opts.windowMs });
      return next();
    }
    if (bucket.count >= opts.max) {
      return c.json(
        { ok: false, error: { message: "Terlalu banyak permintaan. Coba lagi nanti." } },
        429,
      );
    }
    bucket.count += 1;
    return next();
  };
}
