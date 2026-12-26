import { Hono } from "hono";
import { businessProfileSchema, formatOpeningHoursSchedule, validateSlug } from "@tandausaha/shared";
import { requireAuth } from "../middleware/auth.js";
import { requireWorkspaceMember } from "../middleware/workspace.js";
import { query } from "../db/pool.js";
import { audit } from "../lib/audit.js";
import { deleteObject, saveUpload, isAllowedImage } from "../lib/storage.js";
import { generateProfileQrSvg } from "../lib/qr.js";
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

  const derivedLocation =
    [data.regency, data.province].filter((v) => v && v.trim()).join(", ") ||
    data.location ||
    "";
  const derivedOpeningHours = data.openingHoursSchedule
    ? formatOpeningHoursSchedule(data.openingHoursSchedule)
    : (data.openingHours ?? "");

  const res = await query(
    `UPDATE business_profiles SET
      name=$1, slug=$2, tagline=$3, description=$4, category=$5, location=$6,
      province=$7, regency=$8, district=$9, village=$10, google_maps_url=$11,
      opening_hours=$12, opening_hours_schedule=$13,
      whatsapp=$14, phone=$15, email=$16, website=$17, instagram=$18, facebook=$19, tiktok=$20, linkedin=$21, threads=$22,
      address=$23, is_published=$24, updated_at=now()
     WHERE workspace_id=$25 RETURNING *`,
    [
      data.name,
      slug,
      data.tagline ?? "",
      data.description ?? "",
      data.category ?? "",
      derivedLocation,
      data.province ?? "",
      data.regency ?? "",
      data.district ?? "",
      data.village ?? "",
      data.googleMapsUrl ?? "",
      derivedOpeningHours,
      data.openingHoursSchedule ? JSON.stringify(data.openingHoursSchedule) : null,
      data.whatsapp ?? "",
      data.phone ?? "",
      data.email ?? "",
      data.website ?? "",
      data.instagram ?? "",
      data.facebook ?? "",
      data.tiktok ?? "",
      data.linkedin ?? "",
      data.threads ?? "",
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
      { ok: false, error: { message: "Logo harus gambar (jpg/png/webp/gif), maks 1MB." } },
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
      { ok: false, error: { message: "Cover harus gambar (jpg/png/webp/gif), maks 1MB." } },
      400,
    );
  const stored = await saveUpload(file, `workspaces/${m.workspaceId}/cover`, { isPublic: true });
  const res = await query(
    `UPDATE business_profiles SET cover_key=$1, cover_url=$2, updated_at=now() WHERE workspace_id=$3 RETURNING *`,
    [stored.key, stored.url, m.workspaceId],
  );
  return c.json({ ok: true, data: mapProfile(res.rows[0]) });
});

businessRoutes.post("/gallery", requireWorkspaceMember(["owner", "admin"]), async (c) => {
  const m = c.get("membership")!;
  const currentRes = await query<{ gallery_images: Array<{ key: string; url: string | null }> }>(
    `SELECT gallery_images FROM business_profiles WHERE workspace_id=$1`,
    [m.workspaceId],
  );
  const current = Array.isArray(currentRes.rows[0]?.gallery_images)
    ? currentRes.rows[0].gallery_images
    : [];
  if (current.length >= 3) {
    return c.json({ ok: false, error: { message: "Galeri maksimal 3 foto." } }, 400);
  }
  const body = await c.req.parseBody();
  const file = body["file"];
  if (!(file instanceof File)) {
    return c.json({ ok: false, error: { message: "File foto galeri diperlukan." } }, 400);
  }
  if (!isAllowedImage(file)) {
    return c.json(
      { ok: false, error: { message: "Foto galeri harus gambar (jpg/png/webp/gif), maks 1MB." } },
      400,
    );
  }
  const stored = await saveUpload(file, `workspaces/${m.workspaceId}/gallery`, { isPublic: true });
  const next = [...current, { key: stored.key, url: stored.url }];
  const res = await query(
    `UPDATE business_profiles SET gallery_images=$1::jsonb, updated_at=now() WHERE workspace_id=$2 RETURNING *`,
    [JSON.stringify(next), m.workspaceId],
  );
  await audit({
    actorUserId: c.get("user")!.id,
    workspaceId: m.workspaceId,
    action: "business.gallery.upload",
    entityType: "business_profile",
    entityId: res.rows[0]?.id,
    metadata: { key: stored.key },
  });
  return c.json({ ok: true, data: mapProfile(res.rows[0]) });
});

businessRoutes.delete("/gallery", requireWorkspaceMember(["owner", "admin"]), async (c) => {
  const m = c.get("membership")!;
  const key = (c.req.query("key") ?? "").trim();
  if (!key) {
    return c.json({ ok: false, error: { message: "Parameter key foto diperlukan." } }, 400);
  }
  const currentRes = await query<{ gallery_images: Array<{ key: string; url: string | null }> }>(
    `SELECT gallery_images FROM business_profiles WHERE workspace_id=$1`,
    [m.workspaceId],
  );
  const current = Array.isArray(currentRes.rows[0]?.gallery_images)
    ? currentRes.rows[0].gallery_images
    : [];
  const exists = current.some((g) => g?.key === key);
  if (!exists) {
    return c.json({ ok: false, error: { message: "Foto galeri tidak ditemukan." } }, 404);
  }
  const next = current.filter((g) => g?.key !== key);
  const res = await query(
    `UPDATE business_profiles SET gallery_images=$1::jsonb, updated_at=now() WHERE workspace_id=$2 RETURNING *`,
    [JSON.stringify(next), m.workspaceId],
  );
  await deleteObject(key).catch(() => undefined);
  await audit({
    actorUserId: c.get("user")!.id,
    workspaceId: m.workspaceId,
    action: "business.gallery.delete",
    entityType: "business_profile",
    entityId: res.rows[0]?.id,
    metadata: { key },
  });
  return c.json({ ok: true, data: mapProfile(res.rows[0]) });
});

businessRoutes.get("/qr", requireWorkspaceMember(), async (c) => {
  const m = c.get("membership")!;
  const res = await query(`SELECT slug, logo_key, logo_url FROM business_profiles WHERE workspace_id=$1`, [
    m.workspaceId,
  ]);
  const row = res.rows[0] as { slug?: string; logo_key?: string | null; logo_url?: string | null } | undefined;
  const slug = row?.slug;
  if (!slug) return c.json({ ok: false, error: { message: "Profil bisnis belum ada." } }, 404);
  const publicUrl = `${config.appBaseUrl.replace(/\/$/, "")}/${slug}`;
  const svg = await generateProfileQrSvg({
    url: publicUrl,
    width: 512,
    logoKey: row?.logo_key,
    logoUrl: row?.logo_url,
  });
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  return c.json({ ok: true, data: { url: publicUrl, qrDataUrl: dataUrl } });
});

businessRoutes.get("/geocode", requireWorkspaceMember(), async (c) => {
  const q = (c.req.query("q") ?? "").trim();
  if (q.length < 3) {
    return c.json({ ok: false, error: { message: "Alamat terlalu singkat untuk geocoding." } }, 400);
  }
  const fallbackUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=id&q=${encodeURIComponent(q)}`;
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "TandaUsaha/1.0 (https://tandausaha.id)",
      },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      return c.json({ ok: true, data: { lat: null, lon: null, displayName: q, googleMapsUrl: fallbackUrl } });
    }
    const items = (await res.json()) as Array<{ lat?: string; lon?: string; display_name?: string }>;
    const top = items[0];
    if (top?.lat && top?.lon) {
      const lat = Number(top.lat);
      const lon = Number(top.lon);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        return c.json({
          ok: true,
          data: {
            lat,
            lon,
            displayName: top.display_name ?? q,
            googleMapsUrl: `https://www.google.com/maps?q=${lat},${lon}`,
          },
        });
      }
    }
  } catch {
    // fallback to Google Maps search URL
  }
  return c.json({ ok: true, data: { lat: null, lon: null, displayName: q, googleMapsUrl: fallbackUrl } });
});

businessRoutes.get("/reverse-geocode", requireWorkspaceMember(), async (c) => {
  const lat = Number(c.req.query("lat"));
  const lon = Number(c.req.query("lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return c.json({ ok: false, error: { message: "Koordinat tidak valid." } }, 400);
  }
  const googleMapsUrl = `https://www.google.com/maps?q=${lat},${lon}`;
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lon))}`;
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "TandaUsaha/1.0 (https://tandausaha.id)" },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      return c.json({ ok: true, data: { lat, lon, displayName: "", address: {}, googleMapsUrl } });
    }
    const item = (await res.json()) as { display_name?: string; address?: Record<string, string> };
    return c.json({
      ok: true,
      data: {
        lat,
        lon,
        displayName: item.display_name ?? "",
        address: item.address ?? {},
        googleMapsUrl,
      },
    });
  } catch {
    return c.json({ ok: true, data: { lat, lon, displayName: "", address: {}, googleMapsUrl } });
  }
});

function mapProfile(row: any) {
  if (!row) return null;
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    slug: row.slug,
    tagline: row.tagline ?? "",
    description: row.description,
    category: row.category,
    location: row.location,
    province: row.province ?? "",
    regency: row.regency ?? "",
    district: row.district ?? "",
    village: row.village ?? "",
    googleMapsUrl: row.google_maps_url ?? "",
    address: row.address,
    openingHours: row.opening_hours,
    openingHoursSchedule: row.opening_hours_schedule ?? null,
    whatsapp: row.whatsapp,
    phone: row.phone,
    email: row.email,
    website: row.website,
    instagram: row.instagram,
    facebook: row.facebook,
    tiktok: row.tiktok,
    linkedin: row.linkedin ?? "",
    threads: row.threads ?? "",
    logoUrl: row.logo_url,
    coverUrl: row.cover_url,
    galleryImages: Array.isArray(row.gallery_images)
      ? row.gallery_images
          .filter((g: any) => g && typeof g.key === "string")
          .map((g: any) => ({ key: g.key, url: g.url ?? null }))
          .slice(0, 3)
      : [],
    isPublished: row.is_published,
    verificationBadge: row.verification_badge,
    updatedAt: row.updated_at,
  };
}
