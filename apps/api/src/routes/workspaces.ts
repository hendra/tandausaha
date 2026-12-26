import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import {
  createWorkspaceSchema,
  updateWorkspaceSchema,
  normalizeSlug,
  isReservedSlug,
  PLAN_DEFINITIONS,
  type PlanId,
} from "@tandausaha/shared";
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
  const countRes = await query<{ c: number }>(
    `SELECT COUNT(*)::int as c
     FROM workspace_memberships wm
     JOIN workspaces w ON w.id = wm.workspace_id
     WHERE wm.user_id = $1 AND w.deleted_at IS NULL`,
    [user.id],
  );
  const maxWorkspaces = PLAN_DEFINITIONS.free.limits.maxWorkspaces;
  if ((countRes.rows[0]?.c ?? 0) >= maxWorkspaces) {
    return c.json(
      {
        ok: false,
        error: {
          message: maxWorkspaces >= 999999
            ? "Batas workspace paket Gratis tercapai."
            : `Batas workspace paket Gratis tercapai (maksimal ${maxWorkspaces} workspace).`,
        },
      },
      403,
    );
  }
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

    const existingMember = await query(
      `SELECT 1 FROM workspace_memberships WHERE workspace_id=$1 AND user_id=$2`,
      [m.workspaceId, target.id],
    );
    if (!existingMember.rowCount) {
      const plan = PLAN_DEFINITIONS[m.planId as PlanId] ?? PLAN_DEFINITIONS.free;
      const countRes = await query<{ c: number; has_target: boolean }>(
        `WITH owner_workspaces AS (
           SELECT DISTINCT wm_owner.workspace_id
           FROM workspace_memberships wm_owner
           JOIN workspace_memberships wm_cur
             ON wm_cur.user_id = wm_owner.user_id AND wm_cur.role = 'owner'
           JOIN workspaces w ON w.id = wm_owner.workspace_id
           WHERE wm_cur.workspace_id = $1 AND wm_owner.role = 'owner' AND w.deleted_at IS NULL
         )
         SELECT COUNT(DISTINCT wm_all.user_id)::int as c,
                BOOL_OR(wm_all.user_id = $2) as has_target
         FROM workspace_memberships wm_all
         WHERE wm_all.workspace_id IN (SELECT workspace_id FROM owner_workspaces)`,
        [m.workspaceId, target.id],
      );
      const memberCount = countRes.rows[0]?.c ?? 0;
      const alreadyInAccount = !!countRes.rows[0]?.has_target;
      if (!alreadyInAccount && memberCount >= plan.limits.maxMembers) {
        return c.json(
          {
            ok: false,
            error: {
              message:
                plan.limits.maxMembers >= 999999
                  ? `Batas anggota paket ${plan.name} tercapai.`
                  : `Batas anggota paket ${plan.name} tercapai (maksimal ${plan.limits.maxMembers} anggota untuk seluruh workspace).`,
            },
          },
          400,
        );
      }
    }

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

workspaceRoutes.delete(
  "/:workspaceId/members/:userId",
  requireWorkspaceMember(["owner", "admin"]),
  async (c) => {
    const m = c.get("membership")!;
    const userId = c.req.param("userId");
    const targetRes = await query<{ role: string }>(
      `SELECT role FROM workspace_memberships WHERE workspace_id=$1 AND user_id=$2`,
      [m.workspaceId, userId],
    );
    const target = targetRes.rows[0];
    if (!target) {
      return c.json({ ok: false, error: { message: "Anggota tidak ditemukan." } }, 404);
    }

    if (target.role === "owner" && m.role !== "owner") {
      return c.json(
        { ok: false, error: { message: "Hanya owner yang dapat menghapus owner." } },
        403,
      );
    }
    if (target.role === "owner") {
      const owners = await query<{ c: number }>(
        `SELECT COUNT(*)::int as c FROM workspace_memberships WHERE workspace_id=$1 AND role='owner'`,
        [m.workspaceId],
      );
      if ((owners.rows[0]?.c ?? 0) <= 1) {
        return c.json(
          { ok: false, error: { message: "Tidak bisa menghapus owner terakhir." } },
          400,
        );
      }
    }

    await query(`DELETE FROM workspace_memberships WHERE workspace_id=$1 AND user_id=$2`, [
      m.workspaceId,
      userId,
    ]);
    await audit({
      actorUserId: c.get("user")!.id,
      workspaceId: m.workspaceId,
      action: "workspace.member.remove",
      entityType: "membership",
      entityId: userId,
      metadata: { role: target.role },
    });
    return c.json({ ok: true, data: { ok: true } });
  },
);

workspaceRoutes.patch(
  "/:workspaceId",
  requireWorkspaceMember(["owner", "admin"]),
  zValidator("json", updateWorkspaceSchema),
  async (c) => {
    const m = c.get("membership")!;
    const user = c.get("user")!;
    const { name } = c.req.valid("json");
    const res = await query<{ id: string; name: string; planId: string }>(
      `UPDATE workspaces SET name=$1, updated_at=now()
       WHERE id=$2 AND deleted_at IS NULL
       RETURNING id, name, plan_id as "planId"`,
      [name, m.workspaceId],
    );
    if (!res.rowCount) {
      return c.json({ ok: false, error: { message: "Workspace tidak ditemukan." } }, 404);
    }
    await audit({
      actorUserId: user.id,
      workspaceId: m.workspaceId,
      action: "workspace.rename",
      entityType: "workspace",
      entityId: m.workspaceId,
      metadata: { name },
    });
    return c.json({ ok: true, data: res.rows[0] });
  },
);

workspaceRoutes.delete("/:workspaceId", requireWorkspaceMember(["owner"]), async (c) => {
  const m = c.get("membership")!;
  const user = c.get("user")!;
  const countRes = await query<{ c: number }>(
    `SELECT COUNT(*)::int as c
     FROM workspace_memberships wm
     JOIN workspaces w ON w.id = wm.workspace_id
     WHERE wm.user_id = $1 AND w.deleted_at IS NULL`,
    [user.id],
  );
  const workspaceCount = countRes.rows[0]?.c ?? 0;
  if (workspaceCount <= 1) {
    return c.json(
      { ok: false, error: { message: "Workspace terakhir tidak dapat dihapus." } },
      400,
    );
  }

  await query(
    `UPDATE workspaces SET deleted_at=now(), updated_at=now() WHERE id=$1 AND deleted_at IS NULL`,
    [m.workspaceId],
  );
  await audit({
    actorUserId: user.id,
    workspaceId: m.workspaceId,
    action: "workspace.delete",
    entityType: "workspace",
    entityId: m.workspaceId,
  });
  return c.json({ ok: true, data: { deleted: true } });
});
