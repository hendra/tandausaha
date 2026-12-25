import { Hono } from "hono";
import { query, withTransaction } from "../db/pool.js";
import { invalidateAuthCacheForHeader, requireAuth } from "../middleware/auth.js";
import { audit } from "../lib/audit.js";
import { normalizeSlug, isReservedSlug, updateMyProfileSchema } from "@tandausaha/shared";

export const authRoutes = new Hono();

// Returns current authenticated user (from Supabase access token) and their workspaces.
authRoutes.get("/me", requireAuth, async (c) => {
  const user = c.get("user")!;
  const memberships = await query(
    `SELECT wm.workspace_id as "workspaceId", w.name as "workspaceName", wm.role, w.plan_id as "planId",
            bp.slug as "businessSlug", bp.name as "businessName"
     FROM workspace_memberships wm
     JOIN workspaces w ON w.id = wm.workspace_id
     LEFT JOIN business_profiles bp ON bp.workspace_id = w.id
     WHERE wm.user_id = $1 AND w.deleted_at IS NULL
     ORDER BY w.created_at ASC`,
    [user.id],
  );
  return c.json({ ok: true, data: { user, workspaces: memberships.rows } });
});

authRoutes.put("/me", requireAuth, async (c) => {
  const user = c.get("user")!;
  const body = await c.req.json().catch(() => ({}));
  const parsed = updateMyProfileSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { ok: false, error: { message: "Data profil tidak valid.", details: parsed.error.flatten() } },
      400,
    );
  }
  const { name } = parsed.data;
  const res = await query(
    `UPDATE users SET name=$1, updated_at=now() WHERE id=$2
     RETURNING id, email, name, is_platform_admin as "isPlatformAdmin", email_verified_at as "emailVerifiedAt", supabase_user_id as "supabaseUserId"`,
    [name, user.id],
  );
  await invalidateAuthCacheForHeader(c.req.header("authorization"));
  await audit({
    actorUserId: user.id,
    action: "user.profile.update",
    entityType: "user",
    entityId: user.id,
  });
  return c.json({ ok: true, data: { user: res.rows[0] } });
});

/**
 * Idempotent bootstrap for a Supabase-authenticated user.
 * Creates a default workspace + business profile if the user has no workspace yet.
 * This replaces the old custom /register side-effect while keeping app data model.
 */
authRoutes.post("/bootstrap", requireAuth, async (c) => {
  const user = c.get("user")!;
  const body = (await c.req.json().catch(() => ({}))) as any;
  const workspaceName = String(body.workspaceName ?? "").trim() || `Usaha ${user.name || "Baru"}`;

  const outcome = await withTransaction(async (tx) => {
    // Serialize concurrent bootstrap calls for the same user so double-mounts cannot create duplicate workspaces.
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [user.id]);

    const existing = await tx.query(
      `SELECT wm.workspace_id as "workspaceId", w.name as "workspaceName", wm.role, w.plan_id as "planId",
              bp.slug as "businessSlug", bp.name as "businessName"
       FROM workspace_memberships wm
       JOIN workspaces w ON w.id = wm.workspace_id
       LEFT JOIN business_profiles bp ON bp.workspace_id = w.id
       WHERE wm.user_id = $1 AND w.deleted_at IS NULL
       ORDER BY w.created_at ASC`,
      [user.id],
    );
    if (existing.rowCount) {
      return { created: false as const, workspaces: existing.rows };
    }

    const wsRes = await tx.query(
      `INSERT INTO workspaces (name, plan_id, created_by) VALUES ($1,'free',$2) RETURNING id, name, plan_id as "planId"`,
      [workspaceName, user.id],
    );
    const ws = wsRes.rows[0] as { id: string; name: string; planId: string };
    await tx.query(
      `INSERT INTO workspace_memberships (workspace_id, user_id, role) VALUES ($1,$2,'owner')`,
      [ws.id, user.id],
    );
    await tx.query(
      `INSERT INTO subscriptions (workspace_id, plan_id, status, provider) VALUES ($1,'free','active','mock')`,
      [ws.id],
    );
    let slug = normalizeSlug(workspaceName) || `usaha-${user.id.slice(0, 6)}`;
    if (isReservedSlug(slug)) slug = `${slug}-usaha`;
    const slugExists = await tx.query(`SELECT 1 FROM business_profiles WHERE slug = $1`, [slug]);
    if (slugExists.rowCount) slug = `${slug}-${user.id.slice(0, 4)}`;
    await tx.query(
      `INSERT INTO business_profiles (workspace_id, name, slug, email) VALUES ($1,$2,$3,$4)`,
      [ws.id, workspaceName, slug, user.email],
    );
    return { created: true as const, workspace: ws };
  });

  if (!outcome.created) {
    return c.json({ ok: true, data: { user, workspaces: outcome.workspaces, created: false } });
  }

  await audit({ actorUserId: user.id, workspaceId: outcome.workspace.id, action: "auth.bootstrap", entityType: "user", entityId: user.id });
  return c.json({ ok: true, data: { user, workspace: outcome.workspace, created: true } }, 201);
});

// Stateless logout endpoint (Supabase session is cleared client-side).
authRoutes.post("/logout", async (c) => {
  return c.json({ ok: true, data: { loggedOut: true } });
});
