import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { createWorkspaceSchema, normalizeSlug, isReservedSlug } from "@tandausaha/shared";
import { requireAuth } from "../middleware/auth.js";
import { requireWorkspaceMember } from "../middleware/workspace.js";
import { query, withTransaction } from "../db/pool.js";
import { audit } from "../lib/audit.js";

export const workspaceRoutes = new Hono();

workspaceRoutes.use("*", requireAuth);

workspaceRoutes.get("/", async (c) => {
  const user = c.get("user")!;
  const res = await query(
    `SELECT wm.workspace_id as "workspaceId", w.name as "workspaceName", wm.role, w.plan_id as "planId",
            bp.slug as "businessSlug", bp.name as "businessName"
     FROM workspace_memberships wm
     JOIN workspaces w ON w.id = wm.workspace_id
     LEFT JOIN business_profiles bp ON bp.workspace_id = w.id
     WHERE wm.user_id = $1 AND w.deleted_at IS NULL
     ORDER BY w.created_at ASC`,
    [user.id],
  );
  return c.json({ ok: true, data: res.rows });
});

workspaceRoutes.post("/", zValidator("json", createWorkspaceSchema), async (c) => {
  const user = c.get("user")!;
  const { name } = c.req.valid("json");
  const result = await withTransaction(async (tx) => {
    const wsRes = await tx.query(
      `INSERT INTO workspaces (name, plan_id, created_by) VALUES ($1,'free',$2) RETURNING id, name, plan_id as "planId"`,
      [name, user.id],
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
    let slug = normalizeSlug(name) || `usaha-${ws.id.slice(0, 6)}`;
    if (isReservedSlug(slug)) slug = `${slug}-usaha`;
    const exists = await tx.query(`SELECT 1 FROM business_profiles WHERE slug=$1`, [slug]);
    if (exists.rowCount) slug = `${slug}-${ws.id.slice(0, 4)}`;
    await tx.query(`INSERT INTO business_profiles (workspace_id, name, slug) VALUES ($1,$2,$3)`, [
      ws.id,
      name,
      slug,
    ]);
    return ws;
  });
  await audit({
    actorUserId: user.id,
    workspaceId: result.id,
    action: "workspace.create",
    entityType: "workspace",
    entityId: result.id,
  });
  return c.json({ ok: true, data: result }, 201);
});

workspaceRoutes.get("/:workspaceId", requireWorkspaceMember(), async (c) => {
  const m = c.get("membership")!;
  const ws = await query(
    `SELECT w.id, w.name, w.plan_id as "planId", w.created_at as "createdAt", w.suspended_at as "suspendedAt"
     FROM workspaces w WHERE w.id=$1`,
    [m.workspaceId],
  );
  return c.json({ ok: true, data: { ...ws.rows[0], role: m.role } });
});

workspaceRoutes.get("/:workspaceId/members", requireWorkspaceMember(), async (c) => {
  const m = c.get("membership")!;
  const res = await query(
    `SELECT u.id, u.name, u.email, wm.role, wm.created_at as "joinedAt"
     FROM workspace_memberships wm JOIN users u ON u.id=wm.user_id
     WHERE wm.workspace_id=$1 ORDER BY wm.created_at ASC`,
    [m.workspaceId],
  );
  return c.json({ ok: true, data: res.rows });
});

workspaceRoutes.post(
  "/:workspaceId/members",
  requireWorkspaceMember(["owner", "admin"]),
  async (c) => {
    const m = c.get("membership")!;
    const body = await c.req.json<{ email?: string; role?: string }>();
    const email = String(body.email ?? "")
      .trim()
      .toLowerCase();
    const role = body.role === "admin" ? "admin" : body.role === "member" ? "member" : null;
    if (!email || !role)
      return c.json(
        { ok: false, error: { message: "Email dan peran (admin/member) diperlukan." } },
        400,
      );
    const userRes = await query<{ id: string }>(`SELECT id FROM users WHERE email=$1`, [email]);
    const target = userRes.rows[0];
    if (!target)
      return c.json(
        { ok: false, error: { message: "Pengguna belum terdaftar. Minta mereka mendaftar dulu." } },
        404,
      );
    await query(
      `INSERT INTO workspace_memberships (workspace_id, user_id, role) VALUES ($1,$2,$3)
     ON CONFLICT (workspace_id, user_id) DO UPDATE SET role=EXCLUDED.role`,
      [m.workspaceId, target.id, role],
    );
    await audit({
      actorUserId: c.get("user")!.id,
      workspaceId: m.workspaceId,
      action: "workspace.member.upsert",
      entityType: "membership",
      entityId: target.id,
      metadata: { role },
    });
    return c.json({ ok: true, data: { ok: true } });
  },
);

workspaceRoutes.patch(
  "/:workspaceId/members/:userId",
  requireWorkspaceMember(["owner"]),
  async (c) => {
    const m = c.get("membership")!;
    const userId = c.req.param("userId");
    const body = await c.req.json<{ role?: string }>();
    const role = body.role;
    if (role !== "admin" && role !== "member" && role !== "owner") {
      return c.json({ ok: false, error: { message: "Peran tidak valid." } }, 400);
    }
    // prevent demoting last owner
    if (role !== "owner") {
      const owners = await query(
        `SELECT user_id FROM workspace_memberships WHERE workspace_id=$1 AND role='owner'`,
        [m.workspaceId],
      );
      if (owners.rowCount === 1 && (owners.rows[0] as any).user_id === userId) {
        return c.json(
          { ok: false, error: { message: "Tidak bisa menurunkan owner terakhir." } },
          400,
        );
      }
    }
    await query(`UPDATE workspace_memberships SET role=$1 WHERE workspace_id=$2 AND user_id=$3`, [
      role,
      m.workspaceId,
      userId,
    ]);
    await audit({
      actorUserId: c.get("user")!.id,
      workspaceId: m.workspaceId,
      action: "workspace.member.role_change",
      entityType: "membership",
      entityId: userId,
      metadata: { role },
    });
    return c.json({ ok: true, data: { ok: true } });
  },
);
