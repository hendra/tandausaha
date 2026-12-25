import { Hono } from "hono";
import QRCode from "qrcode";
import { businessProfileSchema, validateSlug } from "@tandausaha/shared";
import { requireAuth } from "../middleware/auth.js";
import { requireWorkspaceMember } from "../middleware/workspace.js";
import { query } from "../db/pool.js";
import { audit } from "../lib/audit.js";
import { saveUpload, isAllowedImage } from "../lib/storage.js";
import { config } from "../config.js";

export const businessRoutes = new Hono();
businessRoutes.use("*", requireAuth);

businessRoutes.get("/", requireWorkspaceMember(), async (c) => {
  const m = c.get("membership")!;
  const res = await query(`SELECT * FROM business_profiles WHERE workspace_id=$1`, [m.workspaceId]);
  return c.json({ ok: true, data: mapProfile(res.rows[0]) });
});

businessRoutes.put("/", requireWorkspaceMember(["owner", "admin"]), async (c) => {
  const m = c.get("membership")!;
  const body = await c.req.json();
  const parsed = businessProfileSchema.safeParse(body);
  if (!parsed.success)
    return c.json(
      { ok: false, error: { message: "Data tidak valid.", details: parsed.error.flatten() } },
      400,
    );
  const data = parsed.data;
  const slugCheck = validateSlug(data.slug);
  if (!slugCheck.ok) return c.json({ ok: false, error: { message: slugCheck.reason } }, 400);
  const slug = slugCheck.slug;

  // ensure slug not used by another workspace
  const conflict = await query(
    `SELECT workspace_id FROM business_profiles WHERE slug=$1 AND workspace_id <> $2`,
    [slug, m.workspaceId],
  );
  if (conflict.rowCount)
    return c.json({ ok: false, error: { message: "Slug sudah digunakan usaha lain." } }, 409);

  const res = await query(
    `UPDATE business_profiles SET
      name=$1, slug=$2, description=$3, category=$4, location=$5, opening_hours=$6,
      whatsapp=$7, phone=$8, email=$9, website=$10, instagram=$11, facebook=$12, tiktok=$13,
      address=$14, is_published=$15, updated_at=now()
     WHERE workspace_id=$16 RETURNING *`,
    [
      data.name,
      slug,
      data.description ?? "",
      data.category ?? "",
      data.location ?? "",
      data.openingHours ?? "",
      data.whatsapp ?? "",
      data.phone ?? "",
      data.email ?? "",
      data.website ?? "",
      data.instagram ?? "",
      data.facebook ?? "",
      data.tiktok ?? "",
      data.address ?? "",
      !!data.isPublished,
      m.workspaceId,
    ],
  );
  await audit({
    actorUserId: c.get("user")!.id,
    workspaceId: m.workspaceId,
    action: "business.update",
    entityType: "business_profile",
    entityId: res.rows[0]?.id,
  });
  return c.json({ ok: true, data: mapProfile(res.rows[0]) });
});

businessRoutes.post("/publish", requireWorkspaceMember(["owner", "admin"]), async (c) => {
  const m = c.get("membership")!;
  const res = await query(
    `UPDATE business_profiles SET is_published=true, updated_at=now() WHERE workspace_id=$1 RETURNING *`,
    [m.workspaceId],
  );
  await audit({
    actorUserId: c.get("user")!.id,
    workspaceId: m.workspaceId,
    action: "business.publish",
    entityType: "business_profile",
    entityId: res.rows[0]?.id,
  });
  return c.json({ ok: true, data: mapProfile(res.rows[0]) });
});

businessRoutes.post("/unpublish", requireWorkspaceMember(["owner", "admin"]), async (c) => {
  const m = c.get("membership")!;
  const res = await query(
    `UPDATE business_profiles SET is_published=false, updated_at=now() WHERE workspace_id=$1 RETURNING *`,
    [m.workspaceId],
  );
  await audit({
    actorUserId: c.get("user")!.id,
    workspaceId: m.workspaceId,
    action: "business.unpublish",
    entityType: "business_profile",
    entityId: res.rows[0]?.id,
  });
  return c.json({ ok: true, data: mapProfile(res.rows[0]) });
});

businessRoutes.post("/logo", requireWorkspaceMember(["owner", "admin"]), async (c) => {
  const m = c.get("membership")!;
  const body = await c.req.parseBody();
  const file = body["file"];
  if (!(file instanceof File))
    return c.json({ ok: false, error: { message: "File logo diperlukan." } }, 400);
  if (!isAllowedImage(file))
    return c.json(
      { ok: false, error: { message: "Logo harus gambar (jpg/png/webp/gif), maks 5MB." } },
      400,
    );
  const stored = await saveUpload(file, `workspaces/${m.workspaceId}/logo`, { isPublic: true });
  const res = await query(
    `UPDATE business_profiles SET logo_key=$1, logo_url=$2, updated_at=now() WHERE workspace_id=$3 RETURNING *`,
    [stored.key, stored.url, m.workspaceId],
  );
  return c.json({ ok: true, data: mapProfile(res.rows[0]) });
});

businessRoutes.post("/cover", requireWorkspaceMember(["owner", "admin"]), async (c) => {
  const m = c.get("membership")!;
  const body = await c.req.parseBody();
  const file = body["file"];
  if (!(file instanceof File))
    return c.json({ ok: false, error: { message: "File cover diperlukan." } }, 400);
  if (!isAllowedImage(file))
    return c.json(
      { ok: false, error: { message: "Cover harus gambar (jpg/png/webp/gif), maks 5MB." } },
      400,
    );
  const stored = await saveUpload(file, `workspaces/${m.workspaceId}/cover`, { isPublic: true });
  const res = await query(
    `UPDATE business_profiles SET cover_key=$1, cover_url=$2, updated_at=now() WHERE workspace_id=$3 RETURNING *`,
    [stored.key, stored.url, m.workspaceId],
  );
  return c.json({ ok: true, data: mapProfile(res.rows[0]) });
});

businessRoutes.get("/qr", requireWorkspaceMember(), async (c) => {
  const m = c.get("membership")!;
  const res = await query(`SELECT slug FROM business_profiles WHERE workspace_id=$1`, [
    m.workspaceId,
  ]);
  const slug = res.rows[0]?.slug as string | undefined;
  if (!slug) return c.json({ ok: false, error: { message: "Profil bisnis belum ada." } }, 404);
  const publicUrl = `${config.appBaseUrl.replace(/\/$/, "")}/${slug}`;
  const svg = await QRCode.toString(publicUrl, { type: "svg", width: 512, margin: 1 });
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  return c.json({ ok: true, data: { url: publicUrl, qrDataUrl: dataUrl } });
});

function mapProfile(row: any) {
  if (!row) return null;
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    category: row.category,
    location: row.location,
    address: row.address,
    openingHours: row.opening_hours,
    whatsapp: row.whatsapp,
    phone: row.phone,
    email: row.email,
    website: row.website,
    instagram: row.instagram,
    facebook: row.facebook,
    tiktok: row.tiktok,
    logoUrl: row.logo_url,
    coverUrl: row.cover_url,
    isPublished: row.is_published,
    verificationBadge: row.verification_badge,
    updatedAt: row.updated_at,
  };
}
