import { Hono } from "hono";
import { PLAN_DEFINITIONS, PLAN_IDS } from "@tandausaha/shared";
import { requireAuth } from "../middleware/auth.js";
import { requireWorkspaceMember } from "../middleware/workspace.js";
import { query, withTransaction } from "../db/pool.js";
import { audit } from "../lib/audit.js";

export const billingRoutes = new Hono();
billingRoutes.use("*", requireAuth);

billingRoutes.get("/plans", async (c) => {
  return c.json({ ok: true, data: Object.values(PLAN_DEFINITIONS) });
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
  const m = c.get("membership")!;
  const body = ((await c.req.json().catch(() => ({}))) as any) as any;
  const planId = String(body.planId ?? "");
  if (!PLAN_IDS.includes(planId as any) || planId === "free") {
    return c.json({ ok: false, error: { message: "Paket tidak valid." } }, 400);
  }
  const plan = PLAN_DEFINITIONS[planId as keyof typeof PLAN_DEFINITIONS];
  // Mock payment provider: create a pending "checkout" and immediately confirm in local mock mode.
  // No real payment is collected.
  const eventKey = `mock_checkout_${crypto.randomUUID()}`;
  await withTransaction(async (tx) => {
    await tx.query(
      `INSERT INTO billing_events (workspace_id, provider, event_key, event_type, status, payload)
       VALUES ($1,'mock',$2,'checkout.completed','processed',$3)`,
      [
        m.workspaceId,
        eventKey,
        JSON.stringify({
          planId,
          amount: plan.priceIdrMonthly,
          currency: "IDR",
          note: "Mock payment - no real charge",
        }),
      ],
    );
    await tx.query(`UPDATE workspaces SET plan_id=$1, updated_at=now() WHERE id=$2`, [
      planId,
      m.workspaceId,
    ]);
    await tx.query(
      `INSERT INTO subscriptions (workspace_id, plan_id, status, provider, current_period_end)
       VALUES ($1,$2,'active','mock', now() + interval '30 days')
       ON CONFLICT (workspace_id) DO UPDATE SET plan_id=EXCLUDED.plan_id, status='active', provider='mock', current_period_end=EXCLUDED.current_period_end, updated_at=now()`,
      [m.workspaceId, planId],
    );
  });
  await audit({
    actorUserId: c.get("user")!.id,
    workspaceId: m.workspaceId,
    action: "billing.plan.change",
    entityType: "subscription",
    entityId: m.workspaceId,
    metadata: { planId, provider: "mock" },
  });
  return c.json({
    ok: true,
    data: {
      ok: true,
      planId,
      mode: "mock",
      message: "Paket diperbarui dalam mode mock (tanpa pembayaran nyata).",
    },
  });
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
