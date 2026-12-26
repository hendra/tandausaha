import { Hono } from "hono";
import { verificationRequestSchema } from "@tandausaha/shared";
import { requireAuth } from "../middleware/auth.js";
import { requireWorkspaceMember } from "../middleware/workspace.js";
import { query } from "../db/pool.js";
import { audit } from "../lib/audit.js";
import { saveUpload, isAllowedImage, getSignedDownloadUrl } from "../lib/storage.js";

export const verificationRoutes = new Hono();
verificationRoutes.use("*", requireAuth);

verificationRoutes.get("/", requireWorkspaceMember(), async (c) => {
  const m = c.get("membership")!;
  const res = await query(
    `SELECT * FROM verification_requests WHERE workspace_id=$1 ORDER BY created_at DESC`,
    [m.workspaceId],
  );
  const docs = await query(
    `SELECT id, verification_request_id, original_name, mime_type, size_bytes, created_at FROM verification_documents WHERE workspace_id=$1`,
    [m.workspaceId],
  );
  return c.json({
    ok: true,
    data: res.rows.map((r: any) =>
      mapReq(
        r,
        docs.rows.filter((d: any) => d.verification_request_id === r.id),
      ),
    ),
  });
});

verificationRoutes.post("/", requireWorkspaceMember(["owner", "admin"]), async (c) => {
  const m = c.get("membership")!;
  const body = await c.req.json();
  const parsed = verificationRequestSchema.safeParse(body);
  if (!parsed.success)
    return c.json(
      {
        ok: false,
        error: { message: "Data verifikasi tidak valid.", details: parsed.error.flatten() },
      },
      400,
    );
  const d = parsed.data;
  // one pending at a time
  const pending = await query(
    `SELECT id FROM verification_requests WHERE workspace_id=$1 AND status='pending'`,
    [m.workspaceId],
  );
  if (pending.rowCount)
    return c.json(
      { ok: false, error: { message: "Sudah ada permintaan verifikasi yang menunggu review." } },
      409,
    );
  const bp = await query(`SELECT id FROM business_profiles WHERE workspace_id=$1`, [m.workspaceId]);
  const res = await query(
    `INSERT INTO verification_requests (workspace_id, business_profile_id, status, business_legal_name, business_type, nib, contact_name, contact_email, contact_phone, address, website_or_social, linkedin, notes, declaration_accepted_at, submitted_by)
     VALUES ($1,$2,'pending',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now(),$13) RETURNING *`,
    [
      m.workspaceId,
      bp.rows[0]?.id ?? null,
      d.businessLegalName,
      d.businessType,
      d.nib ?? "",
      d.contactName,
      d.contactEmail,
      d.contactPhone,
      d.address,
      d.websiteOrSocial ?? "",
      d.linkedin ?? "",
      d.notes ?? "",
      c.get("user")!.id,
    ],
  );
  await audit({
    actorUserId: c.get("user")!.id,
    workspaceId: m.workspaceId,
    action: "verification.submit",
    entityType: "verification_request",
    entityId: (res.rows[0] as any).id,
  });
  return c.json({ ok: true, data: mapReq(res.rows[0], []) }, 201);
});

verificationRoutes.post(
  "/:requestId/documents",
  requireWorkspaceMember(["owner", "admin"]),
  async (c) => {
    const m = c.get("membership")!;
    const requestId = c.req.param("requestId");
    const reqRes = await query(
      `SELECT id, status FROM verification_requests WHERE id=$1 AND workspace_id=$2`,
      [requestId, m.workspaceId],
    );
    const vr = reqRes.rows[0] as any;
    if (!vr)
      return c.json(
        { ok: false, error: { message: "Permintaan verifikasi tidak ditemukan." } },
        404,
      );
    if (!["pending", "draft"].includes(vr.status))
      return c.json(
        {
          ok: false,
          error: { message: "Dokumen hanya bisa diunggah saat permintaan masih pending/draft." },
        },
        400,
      );
    const body = await c.req.parseBody();
    const file = body["file"];
    if (!(file instanceof File) || !isAllowedImage(file, 1 * 1024 * 1024))
      return c.json(
        { ok: false, error: { message: "Dokumen harus berupa gambar (JPG/PNG/WEBP/GIF), maks 1MB." } },
        400,
      );
    const stored = await saveUpload(file, `workspaces/${m.workspaceId}/verification`);
    const res = await query(
      `INSERT INTO verification_documents (verification_request_id, workspace_id, file_key, file_url, original_name, mime_type, size_bytes, uploaded_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, verification_request_id, original_name, mime_type, size_bytes, created_at`,
      [
        requestId,
        m.workspaceId,
        stored.key,
        null,
        stored.originalName,
        stored.mimeType,
        stored.size,
        c.get("user")!.id,
      ],
    );
    await audit({
      actorUserId: c.get("user")!.id,
      workspaceId: m.workspaceId,
      action: "verification.document.upload",
      entityType: "verification_document",
      entityId: (res.rows[0] as any).id,
      metadata: { requestId },
    });
    return c.json({ ok: true, data: res.rows[0] }, 201);
  },
);


verificationRoutes.get(
  "/:requestId/documents/:documentId/url",
  requireWorkspaceMember(["owner", "admin"]),
  async (c) => {
    const m = c.get("membership")!;
    const requestId = c.req.param("requestId");
    const documentId = c.req.param("documentId");
    const res = await query<{ id: string; file_key: string; original_name: string }>(
      `SELECT id, file_key, original_name FROM verification_documents
       WHERE id=$1 AND verification_request_id=$2 AND workspace_id=$3`,
      [documentId, requestId, m.workspaceId],
    );
    const doc = res.rows[0];
    if (!doc) return c.json({ ok: false, error: { message: "Dokumen tidak ditemukan." } }, 404);
    const url = await getSignedDownloadUrl(doc.file_key, 300);
    await audit({
      actorUserId: c.get("user")!.id,
      workspaceId: m.workspaceId,
      action: "verification.document.signed_url",
      entityType: "verification_document",
      entityId: doc.id,
    });
    return c.json({ ok: true, data: { url, expiresInSeconds: 300, originalName: doc.original_name } });
  },
);
function mapReq(row: any, docs: any[]) {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    status: row.status,
    businessLegalName: row.business_legal_name,
    businessType: row.business_type,
    nib: row.nib ?? "",
    contactName: row.contact_name,
    contactEmail: row.contact_email,
    contactPhone: row.contact_phone,
    address: row.address,
    websiteOrSocial: row.website_or_social,
    linkedin: row.linkedin ?? "",
    notes: row.notes,
    reviewNote: row.review_note,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
    documents: docs.map((d: any) => ({
      id: d.id,
      originalName: d.original_name,
      mimeType: d.mime_type,
      sizeBytes: Number(d.size_bytes),
      createdAt: d.created_at,
    })),
  };
}
