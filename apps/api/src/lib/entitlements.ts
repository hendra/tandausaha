import { PLAN_DEFINITIONS, type PlanId } from "@tandausaha/shared";
import { query } from "../db/pool.js";

export async function getWorkspacePlan(workspaceId: string) {
  const res = await query<{ plan_id: string }>(`SELECT plan_id FROM workspaces WHERE id=$1`, [
    workspaceId,
  ]);
  const planId = (res.rows[0]?.plan_id ?? "free") as PlanId;
  return PLAN_DEFINITIONS[planId] ?? PLAN_DEFINITIONS.free;
}

export async function enforceLimit(
  workspaceId: string,
  kind: "members" | "catalog" | "invoices" | "whatsapp",
) {
  const plan = await getWorkspacePlan(workspaceId);
  if (kind === "members") {
    const c = await query<{ c: string }>(
      `SELECT COUNT(*)::text as c FROM workspace_memberships WHERE workspace_id=$1`,
      [workspaceId],
    );
    return {
      ok: Number(c.rows[0]?.c ?? 0) < plan.limits.maxMembers,
      plan,
      limit: plan.limits.maxMembers,
    };
  }
  if (kind === "catalog") {
    const c = await query<{ c: string }>(
      `SELECT COUNT(*)::text as c FROM catalog_items WHERE workspace_id=$1`,
      [workspaceId],
    );
    return {
      ok: Number(c.rows[0]?.c ?? 0) < plan.limits.maxCatalogItems,
      plan,
      limit: plan.limits.maxCatalogItems,
    };
  }
  if (kind === "invoices") {
    const c = await query<{ c: string }>(
      `SELECT COUNT(*)::text as c FROM invoices WHERE workspace_id=$1 AND created_at >= date_trunc('month', now())`,
      [workspaceId],
    );
    return {
      ok: Number(c.rows[0]?.c ?? 0) < plan.limits.maxInvoicesPerMonth,
      plan,
      limit: plan.limits.maxInvoicesPerMonth,
    };
  }
  if (kind === "whatsapp") {
    const c = await query<{ c: string }>(
      `SELECT COUNT(*)::text as c FROM whatsapp_messages WHERE workspace_id=$1 AND direction='outbound' AND created_at >= date_trunc('month', now())`,
      [workspaceId],
    );
    return {
      ok: Number(c.rows[0]?.c ?? 0) < plan.limits.maxWhatsappMessagesPerMonth,
      plan,
      limit: plan.limits.maxWhatsappMessagesPerMonth,
    };
  }
  return { ok: true, plan, limit: 0 };
}
