import { Hono } from "hono";
import { requireAuth, requirePlatformAdmin } from "../middleware/auth.js";
import { query, withTransaction } from "../db/pool.js";
import { audit } from "../lib/audit.js";
import { getSignedDownloadUrl } from "../lib/storage.js";

export const adminRoutes = new Hono();
adminRoutes.use("*", requireAuth, requirePlatformAdmin);

adminRoutes.get("/stats", async (c) => {
  const [users, workspaces, businesses, invoices, pendingVerifications, openReports] =
    await Promise.all([
      query(`SELECT COUNT(*)::int as c FROM users`),
      query(`SELECT COUNT(*)::int as c FROM workspaces WHERE deleted_at IS NULL`),
      query(`SELECT COUNT(*)::int as c FROM business_profiles WHERE is_published=true`),
      query(`SELECT COUNT(*)::int as c FROM invoices`),
      query(`SELECT COUNT(*)::int as c FROM verification_requests WHERE status='pending'`),
      query(`SELECT COUNT(*)::int as c FROM business_reports WHERE status IN ('open','reviewing')`),
    ]);
  return c.json({
    ok: true,
    data: {
      users: users.rows[0]?.c ?? 0,
      workspaces: workspaces.rows[0]?.c ?? 0,
      publishedBusinesses: businesses.rows[0]?.c ?? 0,
      invoices: invoices.rows[0]?.c ?? 0,
      pendingVerifications: pendingVerifications.rows[0]?.c ?? 0,
      openReports: openReports.rows[0]?.c ?? 0,
    },
  });
});

adminRoutes.get("/businesses", async (c) => {
  const q = (c.req.query("q") ?? "").trim();
  const params: unknown[] = [];
  let where = "WHERE w.deleted_at IS NULL";
  if (q) {
    params.push(`%${q}%`);
    where += ` AND (bp.name ILIKE $1 OR bp.slug ILIKE $1 OR w.name ILIKE $1)`;
  }
  const res = await query(
    `SELECT w.id as "workspaceId", w.name as "workspaceName", w.plan_id as "planId", w.suspended_at as "suspendedAt", w.suspended_reason as "suspendedReason",
            bp.name, bp.slug, bp.is_published as "isPublished", bp.verification_badge as "verificationBadge", bp.category, bp.location
     FROM workspaces w LEFT JOIN business_profiles bp ON bp.workspace_id=w.id
     ${where} ORDER BY w.created_at DESC LIMIT 200`,
    params,
  );
  return c.json({ ok: true, data: res.rows });
});

adminRoutes.post("/workspaces/:workspaceId/suspend", async (c) => {
  const workspaceId = c.req.param("workspaceId");
  const body = ((await c.req.json().catch(() => ({}))) as any) as any;
  const reason = String((body as any).reason ?? "Pelanggaran kebijakan").slice(0, 500);
  await query(
    `UPDATE workspaces SET suspended_at=now(), suspended_reason=$1, updated_at=now() WHERE id=$2`,
    [reason, workspaceId],
  );
  await query(
    `UPDATE business_profiles SET is_published=false, updated_at=now() WHERE workspace_id=$1`,
    [workspaceId],
  );
  await audit({
    actorUserId: c.get("user")!.id,
    workspaceId,
    action: "admin.workspace.suspend",
    entityType: "workspace",
    entityId: workspaceId,
    metadata: { reason },
  });
  return c.json({ ok: true, data: { suspended: true } });
});

adminRoutes.post("/workspaces/:workspaceId/restore", async (c) => {
  const workspaceId = c.req.param("workspaceId");
  await query(
    `UPDATE workspaces SET suspended_at=NULL, suspended_reason=NULL, updated_at=now() WHERE id=$1`,
    [workspaceId],
  );
  await audit({
    actorUserId: c.get("user")!.id,
    workspaceId,
    action: "admin.workspace.restore",
    entityType: "workspace",
    entityId: workspaceId,
  });
  return c.json({ ok: true, data: { restored: true } });
});

adminRoutes.get("/verification-requests", async (c) => {
  const status = c.req.query("status");
  const params: unknown[] = [];
  let sql = `SELECT vr.*, w.name as workspace_name, bp.slug as business_slug, bp.name as business_name
     FROM verification_requests vr
     JOIN workspaces w ON w.id=vr.workspace_id
     LEFT JOIN business_profiles bp ON bp.id=vr.business_profile_id`;
  if (status) {
    params.push(status);
    sql += ` WHERE vr.status=$1`;
  }
  sql += ` ORDER BY vr.created_at DESC LIMIT 200`;
  const res = await query(sql, params);
  const ids = res.rows.map((r: any) => r.id);
  const docs = ids.length
    ? await query(
        `SELECT id, verification_request_id, original_name, mime_type, size_bytes, created_at FROM verification_documents WHERE verification_request_id = ANY($1::uuid[])`,
        [ids],
      )
    : { rows: [] as any[] };
  return c.json({
    ok: true,
    data: res.rows.map((r: any) => ({
      id: r.id,
      workspaceId: r.workspace_id,
      workspaceName: r.workspace_name,
      businessSlug: r.business_slug,
      businessName: r.business_name,
      status: r.status,
      businessLegalName: r.business_legal_name,
      businessType: r.business_type,
      nib: r.nib ?? "",
      contactName: r.contact_name,
      contactEmail: r.contact_email,
      contactPhone: r.contact_phone,
      address: r.address,
      websiteOrSocial: r.website_or_social,
      linkedin: r.linkedin ?? "",
      notes: r.notes,
      reviewNote: r.review_note,
      reviewedAt: r.reviewed_at,
      createdAt: r.created_at,
      documents: docs.rows
        .filter((d: any) => d.verification_request_id === r.id)
        .map((d: any) => ({
          id: d.id,
          originalName: d.original_name,
          mimeType: d.mime_type,
          sizeBytes: Number(d.size_bytes),
          createdAt: d.created_at,
        })),
    })),
  });
});

adminRoutes.post("/verification-requests/:id/review", async (c) => {
  const id = c.req.param("id");
  const body = ((await c.req.json().catch(() => ({}))) as any) as any;
  const action = String((body as any).action ?? "");
  const note = String((body as any).note ?? "").slice(0, 1000);
  if (!["approve", "reject", "revoke"].includes(action))
    return c.json({ ok: false, error: { message: "Aksi tidak valid." } }, 400);
  const status = action === "approve" ? "approved" : action === "reject" ? "rejected" : "revoked";
  const result = await withTransaction(async (tx) => {
    const res = await tx.query(
      `UPDATE verification_requests SET status=$1, review_note=$2, reviewed_by=$3, reviewed_at=now(), updated_at=now() WHERE id=$4 RETURNING *`,
      [status, note, c.get("user")!.id, id],
    );
    const vr = res.rows[0] as any;
    if (!vr) return null;
    // update badge on business profile
    const badge = status === "approved" ? "documents_reviewed" : "self_declared";
    await tx.query(
      `UPDATE business_profiles SET verification_badge=$1, updated_at=now() WHERE workspace_id=$2`,
      [badge, vr.workspace_id],
    );
    return vr;
  });
  if (!result) return c.json({ ok: false, error: { message: "Permintaan tidak ditemukan." } }, 404);
  await audit({
    actorUserId: c.get("user")!.id,
    workspaceId: (result as any).workspace_id,
    action: `verification.${status}`,
    entityType: "verification_request",
    entityId: id,
    metadata: { note },
  });
  return c.json({ ok: true, data: { ok: true, status } });
});

adminRoutes.get("/verification-documents/:docId/download", async (c) => {
  const docId = c.req.param("docId");
  const res = await query(`SELECT * FROM verification_documents WHERE id=$1`, [docId]);
  const doc = res.rows[0] as any;
  if (!doc) return c.json({ ok: false, error: { message: "Dokumen tidak ditemukan." } }, 404);
  const url = await getSignedDownloadUrl(doc.file_key, 300);
  await audit({ actorUserId: c.get("user")!.id, workspaceId: doc.workspace_id, action: "verification.document.signed_url.admin", entityType: "verification_document", entityId: doc.id });
  return c.json({ ok: true, data: { url, expiresInSeconds: 300, originalName: doc.original_name } });
});

adminRoutes.get("/reports", async (c) => {
  const status = c.req.query("status");
  const params: unknown[] = [];
  let sql = `SELECT br.*, bp.name as business_name, bp.slug as business_slug
     FROM business_reports br JOIN business_profiles bp ON bp.id=br.business_profile_id`;
  if (status) {
    params.push(status);
    sql += ` WHERE br.status=$1`;
  }
  sql += ` ORDER BY br.created_at DESC LIMIT 200`;
  const res = await query(sql, params);
  return c.json({
    ok: true,
    data: res.rows.map((r: any) => ({
      id: r.id,
      businessName: r.business_name,
      businessSlug: r.business_slug,
      reason: r.reason,
      reporterName: r.reporter_name,
      reporterEmail: r.reporter_email,
      status: r.status,
      adminNote: r.admin_note,
      createdAt: r.created_at,
    })),
  });
});

adminRoutes.post("/reports/:id/resolve", async (c) => {
  const id = c.req.param("id");
  const body = ((await c.req.json().catch(() => ({}))) as any) as any;
  const status = String((body as any).status ?? "resolved");
  const note = String((body as any).note ?? "").slice(0, 1000);
  if (!["reviewing", "resolved", "dismissed"].includes(status))
    return c.json({ ok: false, error: { message: "Status tidak valid." } }, 400);
  await query(
    `UPDATE business_reports SET status=$1, admin_note=$2, resolved_by=$3, resolved_at=CASE WHEN $1 IN ('resolved','dismissed') THEN now() ELSE resolved_at END WHERE id=$4`,
    [status, note, c.get("user")!.id, id],
  );
  await audit({
    actorUserId: c.get("user")!.id,
    action: "admin.report.update",
    entityType: "business_report",
    entityId: id,
    metadata: { status, note },
  });
  return c.json({ ok: true, data: { ok: true } });
});

adminRoutes.get("/audit-logs", async (c) => {
  const res = await query(
    `SELECT al.*, u.email as actor_email FROM audit_logs al LEFT JOIN users u ON u.id=al.actor_user_id ORDER BY al.created_at DESC LIMIT 200`,
  );
  return c.json({ ok: true, data: res.rows });
});
