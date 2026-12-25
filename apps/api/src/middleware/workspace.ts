import type { MiddlewareHandler } from "hono";
import { query } from "../db/pool.js";
import type { WorkspaceRole } from "@tandausaha/shared";

export type WorkspaceMembership = {
  workspaceId: string;
  workspaceName: string;
  role: WorkspaceRole;
  planId: string;
};

declare module "hono" {
  interface ContextVariableMap {
    membership: WorkspaceMembership | null;
  }
}

export function requireWorkspaceMember(allowedRoles?: WorkspaceRole[]): MiddlewareHandler {
  return async (c, next) => {
    const user = c.get("user");
    if (!user) return c.json({ ok: false, error: { message: "Anda harus masuk." } }, 401);
    const workspaceId = c.req.param("workspaceId") || c.req.header("x-workspace-id");
    if (!workspaceId)
      return c.json({ ok: false, error: { message: "Workspace tidak ditemukan." } }, 400);

    const res = await query<WorkspaceMembership>(
      `SELECT wm.workspace_id as "workspaceId", w.name as "workspaceName", wm.role, w.plan_id as "planId"
       FROM workspace_memberships wm
       JOIN workspaces w ON w.id = wm.workspace_id
       WHERE wm.workspace_id = $1 AND wm.user_id = $2 AND w.deleted_at IS NULL`,
      [workspaceId, user.id],
    );
    const membership = res.rows[0] ?? null;
    if (!membership)
      return c.json({ ok: false, error: { message: "Akses workspace ditolak." } }, 403);
    if (allowedRoles && !allowedRoles.includes(membership.role)) {
      return c.json(
        { ok: false, error: { message: "Peran Anda tidak memiliki izin untuk aksi ini." } },
        403,
      );
    }
    c.set("membership", membership);
    return next();
  };
}

export function hasRole(role: WorkspaceRole, allowed: WorkspaceRole[]): boolean {
  return allowed.includes(role);
}
