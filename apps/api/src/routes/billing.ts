import { Hono } from "hono";
import { PLAN_DEFINITIONS } from "@tandausaha/shared";
import { requireAuth } from "../middleware/auth.js";
import { requireWorkspaceMember } from "../middleware/workspace.js";
import { query, withTransaction } from "../db/pool.js";
import { audit } from "../lib/audit.js";

export const billingRoutes = new Hono();
billingRoutes.use("*", requireAuth);

billingRoutes.get("/plans", async (c) => {
  return c.json({ ok: true, data: [PLAN_DEFINITIONS.free] });
});

billingRoutes.get("/", requireWorkspaceMember(), async (c) => {
  const m = c.get("membership")!;
  const sub = await query(`SELECT * FROM subscriptions WHERE workspace_id=$1`, [m.workspaceId]);
  const plan = PLAN_DEFINITIONS[m.planId as keyof typeof PLAN_DEFINITIONS] ?? PLAN_DEFINITIONS.free;
  return c.json({
    ok: true,
    data: { workspaceId: m.workspaceId, planId: m.planId, plan, subscription: sub.rows[0] ?? null },
  });
});

billingRoutes.post("/checkout", requireWorkspaceMember(["owner"]), async (c) => {
  return c.json(
    { ok: false, error: { message: "Paket berbayar belum tersedia. Saat ini hanya paket Gratis yang aktif." } },
    400,
  );
});

billingRoutes.post("/cancel", requireWorkspaceMember(["owner"]), async (c) => {
  const m = c.get("membership")!;
  await withTransaction(async (tx) => {
    await tx.query(`UPDATE workspaces SET plan_id='free', updated_at=now() WHERE id=$1`, [
      m.workspaceId,
    ]);
    await tx.query(
      `UPDATE subscriptions SET plan_id='free', status='active', cancel_at_period_end=false, current_period_end=null, updated_at=now() WHERE workspace_id=$1`,
      [m.workspaceId],
    );
    await tx.query(
      `INSERT INTO billing_events (workspace_id, provider, event_key, event_type, status, payload) VALUES ($1,'mock',$2,'subscription.canceled','processed',$3)`,
      [
        m.workspaceId,
        `mock_cancel_${crypto.randomUUID()}`,
        JSON.stringify({ previousPlan: m.planId }),
      ],
    );
  });
  await audit({
    actorUserId: c.get("user")!.id,
    workspaceId: m.workspaceId,
    action: "billing.plan.cancel",
    entityType: "subscription",
    entityId: m.workspaceId,
  });
  return c.json({ ok: true, data: { ok: true, planId: "free" } });
});
