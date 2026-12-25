import type { MiddlewareHandler } from "hono";
import { query } from "../db/pool.js";
import { hasSupabaseTokenVerifierOverride, verifySupabaseAccessToken } from "../lib/supabase.js";

const AUTH_CACHE_TTL_MS = 30_000;
const AUTH_CACHE_MAX = 500;
const authCache = new Map<string, { user: AuthUser; expiresAt: number }>();

async function hashToken(token: string): Promise<string> {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function getCachedAuthUser(key: string): AuthUser | null {
  const entry = authCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    authCache.delete(key);
    return null;
  }
  return entry.user;
}

function setCachedAuthUser(key: string, user: AuthUser): void {
  if (authCache.size >= AUTH_CACHE_MAX) {
    const oldestKey = authCache.keys().next().value;
    if (oldestKey) authCache.delete(oldestKey);
  }
  authCache.set(key, { user, expiresAt: Date.now() + AUTH_CACHE_TTL_MS });
}

export async function invalidateAuthCacheForHeader(authHeader: string | undefined): Promise<void> {
  if (!authHeader) return;
  const m = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!m) return;
  const key = await hashToken(m[1]!.trim());
  authCache.delete(key);
}

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  isPlatformAdmin: boolean;
  emailVerifiedAt: string | null;
  supabaseUserId?: string | null;
};

declare module "hono" {
  interface ContextVariableMap {
    user: AuthUser | null;
    sessionId: string | null;
  }
}

async function ensureLocalUser(supabaseUserId: string, email: string | null | undefined, name?: string | null): Promise<AuthUser | null> {
  // 1) by supabase_user_id
  const byId = await query<AuthUser & { supabase_user_id: string }>(
    `SELECT id, email, name, is_platform_admin as "isPlatformAdmin", email_verified_at as "emailVerifiedAt", supabase_user_id as "supabaseUserId"
     FROM users WHERE supabase_user_id = $1`,
    [supabaseUserId],
  );
  if (byId.rows[0]) return byId.rows[0];

  // 2) link existing local user by email (safe migration path; keeps memberships/roles)
  if (email) {
    const byEmail = await query<AuthUser & { supabase_user_id: string | null }>(
      `SELECT id, email, name, is_platform_admin as "isPlatformAdmin", email_verified_at as "emailVerifiedAt", supabase_user_id as "supabaseUserId"
       FROM users WHERE lower(email)=lower($1)`,
      [email],
    );
    const existing = byEmail.rows[0];
    if (existing) {
      // Only link if not already linked to a different supabase user.
      if (existing.supabaseUserId && existing.supabaseUserId !== supabaseUserId) return null;
      const linked = await query<AuthUser & { supabase_user_id: string }>(
        `UPDATE users SET supabase_user_id=$1, auth_provider='supabase', email_verified_at=COALESCE(email_verified_at, now()), updated_at=now()
         WHERE id=$2 AND (supabase_user_id IS NULL OR supabase_user_id=$1)
         RETURNING id, email, name, is_platform_admin as "isPlatformAdmin", email_verified_at as "emailVerifiedAt", supabase_user_id as "supabaseUserId"`,
        [supabaseUserId, existing.id],
      );
      return linked.rows[0] ?? null;
    }
  }

  // 3) create a local shadow user record (no password). Workspace bootstrap happens via /api/auth/bootstrap.
  if (!email) return null;
  const displayName = (name && String(name).trim()) || email.split("@")[0] || "Pengguna";
  const created = await query<AuthUser & { supabase_user_id: string }>(
    `INSERT INTO users (email, name, password_hash, email_verified_at, is_platform_admin, supabase_user_id, auth_provider)
     VALUES ($1,$2,NULL,now(),false,$3,'supabase')
     ON CONFLICT (email) DO UPDATE SET supabase_user_id=COALESCE(users.supabase_user_id, EXCLUDED.supabase_user_id), updated_at=now()
     RETURNING id, email, name, is_platform_admin as "isPlatformAdmin", email_verified_at as "emailVerifiedAt", supabase_user_id as "supabaseUserId"`,
    [email.toLowerCase(), displayName, supabaseUserId],
  );
  return created.rows[0] ?? null;
}

export const authMiddleware: MiddlewareHandler = async (c, next) => {
  const auth = c.req.header("authorization") || "";
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (!m) {
    c.set("user", null);
    c.set("sessionId", null);
    return next();
  }
  const token = m[1]!.trim();
  if (!token) {
    c.set("user", null);
    c.set("sessionId", null);
    return next();
  }
  const useCache = !hasSupabaseTokenVerifierOverride() && process.env.NODE_ENV !== "test";
  const cacheKey = useCache ? await hashToken(token) : "";
  if (useCache) {
    const cached = getCachedAuthUser(cacheKey);
    if (cached) {
      c.set("user", cached);
      c.set("sessionId", null);
      return next();
    }
  }
  const supaUser = await verifySupabaseAccessToken(token);
  if (!supaUser) {
    c.set("user", null);
    c.set("sessionId", null);
    return next();
  }
  const name = (supaUser.user_metadata?.name as string | undefined) ?? null;
  const local = await ensureLocalUser(supaUser.id, supaUser.email, name);
  if (useCache && local) {
    setCachedAuthUser(cacheKey, local);
  }
  c.set("user", local);
  c.set("sessionId", null);
  return next();
};

export const requireAuth: MiddlewareHandler = async (c, next) => {
  const user = c.get("user");
  if (!user) return c.json({ ok: false, error: { message: "Anda harus masuk." } }, 401);
  return next();
};

export const requirePlatformAdmin: MiddlewareHandler = async (c, next) => {
  const user = c.get("user");
  if (!user) return c.json({ ok: false, error: { message: "Anda harus masuk." } }, 401);
  if (!user.isPlatformAdmin)
    return c.json({ ok: false, error: { message: "Akses admin platform diperlukan." } }, 403);
  return next();
};
