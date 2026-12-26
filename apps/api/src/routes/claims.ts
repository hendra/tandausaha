import { Hono } from "hono";
import { claimRequestSchema } from "@tandausaha/shared";
import { requireAuth } from "../middleware/auth.js";
import { query, withTransaction } from "../db/pool.js";
import { audit } from "../lib/audit.js";
import { rateLimit } from "../middleware/rateLimit.js";

export const claimRoutes = new Hono();
claimRoutes.use("*", requireAuth);

claimRoutes.post(
  "/business/:slug",
  rateLimit({ windowMs: 60_000, max: 5, keyPrefix: "claim-submit" }),
  async (c) => {
    const user = c.get("user")!;
    const slug = c.req.param("slug").toLowerCase();
    const body = await c.req.json().catch(() => ({}));
    const parsed = claimRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { ok: false, error: { message: "Data klaim tidak valid.", details: parsed.error.flatten() } },
        400,
      );
    }
    const d = parsed.data;
    const profileRes = await query<{
      id: string;
      workspace_id: string;
      name: string;
      claim_status: string;
      is_published: boolean;
      directory_hidden_at: string | null;
    }>(
      `SELECT bp.id, bp.workspace_id, bp.name, bp.claim_status, bp.is_published, bp.directory_hidden_at
       FROM business_profiles bp
       JOIN workspaces w ON w.id = bp.workspace_id
       WHERE bp.slug=$1 AND w.deleted_at IS NULL AND w.suspended_at IS NULL`,
      [slug],
    );
    const profile = profileRes.rows[0];
    if (!profile || !profile.is_published || profile.directory_hidden_at) {
      return c.json({ ok: false, error: { message: "Profil bisnis tidak ditemukan." } }, 404);
    }
    if (profile.claim_status !== "unclaimed") {
      return c.json(
        { ok: false, error: { message: "Profil ini tidak tersedia untuk diklaim." } },
        409,
      );
    }

    // Block if requester is already a member of this workspace (should not happen for unclaimed system workspace).
    const member = await query(
      `SELECT 1 FROM workspace_memberships WHERE workspace_id=$1 AND user_id=$2`,
      [profile.workspace_id, user.id],
    );
    if (member.rowCount) {
      return c.json(
        { ok: false, error: { message: "Anda sudah memiliki akses ke workspace bisnis ini." } },
        409,
      );
    }

    const existingPending = await query(
      `SELECT id, status FROM business_claim_requests
       WHERE business_profile_id=$1 AND requester_user_id=$2 AND status='pending' LIMIT 1`,
      [profile.id, user.id],
    );
    if (existingPending.rowCount) {
      return c.json(
        { ok: false, error: { message: "Anda sudah memiliki permohonan klaim yang menunggu review untuk profil ini." } },
        409,
      );
    }

    const anyPending = await query(
      `SELECT id FROM business_claim_requests WHERE business_profile_id=$1 AND status='pending' LIMIT 1`,
      [profile.id],
    );
    if (anyPending.rowCount) {
      return c.json(
        { ok: false, error: { message: "Profil ini sudah memiliki permohonan klaim yang sedang ditinjau." } },
        409,
      );
    }

    const requesterEmail = (d.requesterEmail || user.email || "").trim().toLowerCase();
    let res;
    try {
      res = await query(
        `INSERT INTO business_claim_requests
          (business_profile_id, workspace_id, requester_user_id, status, requester_name, requester_role, requester_email, requester_phone, proof_method, proof_note, website_admin_proof)
         VALUES ($1,$2,$3,'pending',$4,$5,$6,$7,$8,$9,$10)
         RETURNING *`,
        [
          profile.id,
          profile.workspace_id,
          user.id,
          d.requesterName,
          d.requesterRole,
          requesterEmail,
          d.requesterPhone ?? "",
          d.proofMethod,
          d.proofNote,
          d.websiteAdminProof ?? "",
        ],
      );
    } catch (err: any) {
      if (err?.code === "23505") {
        return c.json(
          { ok: false, error: { message: "Permohonan klaim untuk profil ini sudah ada atau sedang diproses." } },
          409,
        );
      }
      throw err;
    }
    const row = res.rows[0] as any;
    await audit({
      actorUserId: user.id,
      workspaceId: profile.workspace_id,
      action: "claim.submit",
      entityType: "business_claim_request",
      entityId: row.id,
      metadata: { slug, profileId: profile.id, proofMethod: d.proofMethod },
    });
    return c.json({ ok: true, data: mapClaim(row, { slug, businessName: profile.name }) }, 201);
  },
);

claimRoutes.get("/mine", async (c) => {
  const user = c.get("user")!;
  const res = await query(
    `SELECT bcr.*, bp.name as business_name, bp.slug as business_slug
     FROM business_claim_requests bcr
     JOIN business_profiles bp ON bp.id = bcr.business_profile_id
     WHERE bcr.requester_user_id=$1
     ORDER BY bcr.created_at DESC
     LIMIT 100`,
    [user.id],
  );
  return c.json({
    ok: true,
    data: res.rows.map((r: any) => mapClaim(r, { slug: r.business_slug, businessName: r.business_name })),
  });
});

claimRoutes.get("/business/:slug/mine", async (c) => {
  const user = c.get("user")!;
  const slug = c.req.param("slug").toLowerCase();
  const res = await query(
    `SELECT bcr.*, bp.name as business_name, bp.slug as business_slug
     FROM business_claim_requests bcr
     JOIN business_profiles bp ON bp.id = bcr.business_profile_id
     WHERE bp.slug=$1 AND bcr.requester_user_id=$2
     ORDER BY bcr.created_at DESC LIMIT 20`,
    [slug, user.id],
  );
  return c.json({
    ok: true,
    data: res.rows.map((r: any) => mapClaim(r, { slug: r.business_slug, businessName: r.business_name })),
  });
});

function mapClaim(row: any, extra?: { slug?: string; businessName?: string }) {
  return {
    id: row.id,
    businessProfileId: row.business_profile_id,
    workspaceId: row.workspace_id,
    requesterUserId: row.requester_user_id,
    status: row.status,
    requesterName: row.requester_name,
    requesterRole: row.requester_role,
    requesterEmail: row.requester_email,
    requesterPhone: row.requester_phone,
    proofMethod: row.proof_method,
    proofNote: row.proof_note,
    websiteAdminProof: row.website_admin_proof,
    reviewNote: row.review_note,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    businessSlug: extra?.slug ?? row.business_slug ?? null,
    businessName: extra?.businessName ?? row.business_name ?? null,
  };
}
