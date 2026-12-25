import type { Context } from "hono";

export function ok<T>(c: Context, data: T, status: 200 | 201 = 200): Response {
  return c.json({ ok: true, data } as { ok: true; data: T }, status);
}

export function fail(
  c: Context,
  message: string,
  status: 400 | 401 | 403 | 404 | 409 | 429 | 500 | 503 = 400,
  details?: unknown,
): Response {
  return c.json(
    { ok: false, error: { message, details } } as {
      ok: false;
      error: { message: string; details?: unknown };
    },
    status,
  );
}

export function getClientIp(c: Context): string {
  return (
    c.req.header("cf-connecting-ip") ||
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
    c.req.header("x-real-ip") ||
    "unknown"
  );
}
