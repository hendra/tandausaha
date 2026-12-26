import { Hono } from "hono";
import { reportSchema } from "@tandausaha/shared";
import { config } from "../config.js";
import { sha256 } from "../lib/crypto.js";
import { query } from "../db/pool.js";
import { getObject, sanitizeStorageKey } from "../lib/storage.js";
import { generateProfileQrSvg } from "../lib/qr.js";
import { rateLimit } from "../middleware/rateLimit.js";

export const publicRoutes = new Hono();

const PUBLIC_MEDIA_KEY_RE = /^workspaces\/[a-zA-Z0-9_-]+\/(logo|cover|catalog|gallery)\/[a-zA-Z0-9._-]+$/;

publicRoutes.get("/media/*", async (c) => {
  const raw = c.req.path.replace(/^\/api\/public\/media\//, "");
  let key: string;
  try {
    const decoded = raw.split("/").map((seg) => decodeURIComponent(seg)).join("/");
    key = sanitizeStorageKey(decoded);
  } catch {
    return c.json({ ok: false, error: { message: "Media tidak valid." } }, 400);
  }
  if (!PUBLIC_MEDIA_KEY_RE.test(key)) {
    return c.json({ ok: false, error: { message: "Media tidak ditemukan." } }, 404);
  }
  const obj = await getObject(key);
  if (!obj) {
    return c.json({ ok: false, error: { message: "Media tidak ditemukan." } }, 404);
  }
  return new Response(new Uint8Array(obj.body), {
    status: 200,
    headers: {
      "Content-Type": obj.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

async function proxyRegion(c: any, path: string, errorMessage: string) {
  try {
    const res = await fetch(`https://wilayah.id/api/${path}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`Upstream region error (${res.status})`);
    const json = (await res.json()) as { data?: Array<{ code: string; name: string }> };
    const items = Array.isArray(json.data) ? json.data : [];
    c.header("Cache-Control", "public, max-age=86400, s-maxage=86400");
    return c.json({ ok: true, data: items });
  } catch {
    return c.json({ ok: false, error: { message: errorMessage } }, 502);
  }
}

publicRoutes.get("/regions/provinces", (c) =>
  proxyRegion(c, "provinces.json", "Gagal memuat daftar provinsi."),
);

publicRoutes.get("/regions/regencies/:provinceCode", (c) => {
  const code = c.req.param("provinceCode").trim();
  if (!/^\d{2}$/.test(code)) {
    return c.json({ ok: false, error: { message: "Kode provinsi tidak valid." } }, 400);
  }
  return proxyRegion(c, `regencies/${code}.json`, "Gagal memuat daftar kabupaten/kota.");
});

publicRoutes.get("/regions/districts/:regencyCode", (c) => {
  const code = c.req.param("regencyCode").trim();
  if (!/^\d{2}\.\d{2}$/.test(code)) {
    return c.json({ ok: false, error: { message: "Kode kabupaten/kota tidak valid." } }, 400);
  }
  return proxyRegion(c, `districts/${code}.json`, "Gagal memuat daftar kecamatan.");
});

publicRoutes.get("/regions/villages/:districtCode", (c) => {
  const code = c.req.param("districtCode").trim();
  if (!/^\d{2}\.\d{2}\.\d{2}$/.test(code)) {
    return c.json({ ok: false, error: { message: "Kode kecamatan tidak valid." } }, 400);
  }
  return proxyRegion(c, `villages/${code}.json`, "Gagal memuat daftar kelurahan/desa.");
});

publicRoutes.get("/directory", async (c) => {
  const q = (c.req.query("q") ?? "").trim();
  const category = (c.req.query("category") ?? "").trim();
  const location = (c.req.query("location") ?? "").trim();
  const page = Math.max(1, Number(c.req.query("page") ?? "1") || 1);
  const limit = Math.min(24, Math.max(1, Number(c.req.query("limit") ?? "12") || 12));
  const offset = (page - 1) * limit;

  const where: string[] = [
    "bp.is_published = true",
    "bp.directory_hidden_at IS NULL",
    "w.suspended_at IS NULL",
    "w.deleted_at IS NULL",
  ];
  const params: unknown[] = [];
  let i = 1;
  if (q) {
    where.push(`(bp.name ILIKE $${i} OR bp.tagline ILIKE $${i} OR bp.description ILIKE $${i} OR bp.category ILIKE $${i})`);
    params.push(`%${q}%`);
    i++;
  }
  if (category) {
    where.push(`bp.category ILIKE $${i}`);
    params.push(`%${category}%`);
    i++;
  }
  if (location) {
    where.push(`(bp.location ILIKE $${i} OR bp.province ILIKE $${i} OR bp.regency ILIKE $${i} OR bp.district ILIKE $${i} OR bp.village ILIKE $${i} OR bp.address ILIKE $${i})`);
    params.push(`%${location}%`);
    i++;
  }
  params.push(limit, offset);
  const sql = `SELECT bp.name, bp.slug, bp.tagline, bp.description, bp.category, bp.location, bp.province, bp.regency, bp.logo_url, bp.cover_url, bp.verification_badge,
                      bp.claim_status, bp.source_kind,
                      (SELECT COUNT(*)::int FROM catalog_items ci WHERE ci.workspace_id=bp.workspace_id AND ci.is_active=true) as "catalogCount",
                      COUNT(*) OVER()::int as "_total"
               FROM business_profiles bp
               JOIN workspaces w ON w.id = bp.workspace_id
               WHERE ${where.join(" AND ")}
               ORDER BY bp.updated_at DESC
               LIMIT $${i} OFFSET $${i + 1}`;
  const res = await query(sql, params);

  let total = (res.rows[0] as any)?._total ?? 0;
  if (res.rows.length === 0 && page > 1) {
    const countParams = params.slice(0, -2);
    const countSql = `SELECT COUNT(*)::int as total FROM business_profiles bp JOIN workspaces w ON w.id=bp.workspace_id WHERE ${where.join(" AND ")}`;
    const countRes = await query<{ total: number }>(countSql, countParams);
    total = countRes.rows[0]?.total ?? 0;
  }

  c.header("Cache-Control", "public, max-age=30, s-maxage=60, stale-while-revalidate=300");
  return c.json({
    ok: true,
    data: {
      items: res.rows.map((r: any) => ({
        name: r.name,
        slug: r.slug,
        tagline: r.tagline ?? "",
        description: r.description,
        category: r.category,
        location: r.location,
        province: r.province ?? "",
        regency: r.regency ?? "",
        logoUrl: r.logo_url,
        coverUrl: r.cover_url,
        verificationBadge: r.verification_badge,
        claimStatus: r.claim_status ?? "claimed",
        sourceKind: r.source_kind ?? "self_registered",
        catalogCount: r.catalogCount,
      })),
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

publicRoutes.get("/business/:slug", async (c) => {
  const slug = c.req.param("slug").toLowerCase();
  const res = await query(
    `SELECT bp.*, w.suspended_at,
            vr.status as verification_status, vr.reviewed_at as verification_reviewed_at
     FROM business_profiles bp
     JOIN workspaces w ON w.id = bp.workspace_id
     LEFT JOIN LATERAL (
       SELECT status, reviewed_at FROM verification_requests v
       WHERE v.workspace_id = bp.workspace_id AND v.status IN ('approved','revoked','rejected','pending')
       ORDER BY v.created_at DESC LIMIT 1
     ) vr ON true
     WHERE bp.slug=$1 AND bp.is_published=true AND bp.directory_hidden_at IS NULL AND w.suspended_at IS NULL AND w.deleted_at IS NULL`,
    [slug],
  );
  const row = res.rows[0] as any;
  if (!row) {
    c.header("Cache-Control", "no-store, no-cache, must-revalidate");
    return c.json({ ok: false, error: { message: "Profil bisnis tidak ditemukan." } }, 404);
  }

  const items = await query(
    `SELECT id, name, description, price_minor, image_url FROM catalog_items
     WHERE workspace_id=$1 AND is_active=true ORDER BY sort_order ASC, created_at DESC`,
    [row.workspace_id],
  );

  c.header("Cache-Control", "public, max-age=30, s-maxage=60, stale-while-revalidate=300");
  return c.json({
    ok: true,
    data: {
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
      galleryUrls: Array.isArray(row.gallery_images)
        ? row.gallery_images.map((g: any) => g?.url).filter(Boolean).slice(0, 3)
        : [],
      verificationBadge: row.verification_badge,
      verificationStatus: row.verification_status,
      verificationReviewedAt: row.verification_reviewed_at,
      claimStatus: row.claim_status ?? "claimed",
      sourceKind: row.source_kind ?? "self_registered",
      claimedAt: row.claimed_at,
      lastImportedAt: row.last_imported_at,
      updatedAt: row.updated_at,
      catalog: items.rows.map((it: any) => ({
        id: it.id,
        name: it.name,
        description: it.description,
        priceMinor: it.price_minor === null ? null : Number(it.price_minor),
        imageUrl: it.image_url,
      })),
    },
  });
});

publicRoutes.get("/business/:slug/qr.svg", async (c) => {
  const slug = c.req.param("slug").toLowerCase();
  const res = await query<{ slug: string; logo_key: string | null; logo_url: string | null }>(
    `SELECT bp.slug, bp.logo_key, bp.logo_url
     FROM business_profiles bp
     JOIN workspaces w ON w.id = bp.workspace_id
     WHERE bp.slug=$1 AND bp.is_published=true AND bp.directory_hidden_at IS NULL AND w.suspended_at IS NULL AND w.deleted_at IS NULL`,
    [slug],
  );
  const row = res.rows[0];
  if (!row) {
    return c.text("Not found", 404);
  }
  const publicUrl = `${config.appBaseUrl.replace(/\/$/, "")}/${row.slug}`;
  const svg = await generateProfileQrSvg({
    url: publicUrl,
    width: 280,
    logoKey: row.logo_key,
    logoUrl: row.logo_url,
  });
  c.header("Content-Type", "image/svg+xml; charset=utf-8");
  c.header("Cache-Control", "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400");
  return c.body(svg);
});

publicRoutes.post(
  "/business/:slug/report",
  rateLimit({ windowMs: 60_000, max: 5, keyPrefix: "report" }),
  async (c) => {
    const slug = c.req.param("slug").toLowerCase();
    const body = (await c.req.json().catch(() => ({}))) as any;
    const parsed = reportSchema.safeParse(body);
    if (!parsed.success)
      return c.json(
        {
          ok: false,
          error: { message: "Data laporan tidak valid.", details: parsed.error.flatten() },
        },
        400,
      );
    const bp = await query<{ id: string }>(
      `SELECT bp.id FROM business_profiles bp JOIN workspaces w ON w.id=bp.workspace_id
       WHERE bp.slug=$1 AND bp.is_published=true AND bp.directory_hidden_at IS NULL AND w.suspended_at IS NULL AND w.deleted_at IS NULL`,
      [slug],
    );
    const profile = bp.rows[0];
    if (!profile)
      return c.json({ ok: false, error: { message: "Profil bisnis tidak ditemukan." } }, 404);
    const d = parsed.data;
    await query(
      `INSERT INTO business_reports (business_profile_id, reason, report_type, requested_change, reporter_name, reporter_email, reporter_phone)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [profile.id, d.reason, d.reportType ?? "inaccuracy", d.requestedChange ?? "", d.reporterName ?? "", d.reporterEmail ?? "", d.reporterPhone ?? ""],
    );
    return c.json({ ok: true, data: { received: true } });
  },
);

publicRoutes.get("/sitemap-businesses", async (c) => {
  const res = await query<{ slug: string; updated_at: string }>(
    `SELECT bp.slug, bp.updated_at FROM business_profiles bp
     JOIN workspaces w ON w.id=bp.workspace_id
     WHERE bp.is_published=true AND bp.directory_hidden_at IS NULL AND w.suspended_at IS NULL AND w.deleted_at IS NULL
     ORDER BY bp.updated_at DESC LIMIT 5000`,
  );
  c.header("Cache-Control", "public, max-age=300, s-maxage=600, stale-while-revalidate=1800");
  return c.json({
    ok: true,
    data: res.rows.map((r) => ({ slug: r.slug, updatedAt: r.updated_at })),
  });
});

publicRoutes.get("/invoice/:token", async (c) => {
  const token = c.req.param("token");
  const tokenHash = sha256(token);
  const inv = await query(
    `SELECT i.*, bp.name as business_name, bp.slug as business_slug, bp.address as business_address, bp.email as business_email, bp.phone as business_phone
     FROM invoice_public_tokens t
     JOIN invoices i ON i.id = t.invoice_id
     JOIN business_profiles bp ON bp.workspace_id = i.workspace_id
     WHERE t.token_hash=$1 AND t.revoked_at IS NULL AND (t.expires_at IS NULL OR t.expires_at > now())`,
    [tokenHash],
  );
  const invoice = inv.rows[0] as any;
  if (!invoice) {
    return c.json(
      { ok: false, error: { message: "Tautan invoice tidak valid atau sudah dicabut." } },
      404,
    );
  }
  const [lines, payments] = await Promise.all([
    query(`SELECT * FROM invoice_lines WHERE invoice_id=$1 ORDER BY position ASC`, [invoice.id]),
    query(
      `SELECT amount_minor, paid_at, method, note FROM invoice_payments WHERE invoice_id=$1 ORDER BY paid_at ASC`,
      [invoice.id],
    ),
  ]);
  c.header("Cache-Control", "private, no-store");
  return c.json({ ok: true, data: mapPublicInvoice(invoice, lines.rows, payments.rows) });
});

function mapPublicInvoice(inv: any, lines: any[], payments: any[]) {
  return {
    invoiceNumber: inv.invoice_number,
    status: inv.status,
    customerName: inv.customer_name,
    customerEmail: inv.customer_email,
    customerAddress: inv.customer_address,
    issueDate: inv.issue_date,
    dueDate: inv.due_date,
    currency: inv.currency,
    subtotalMinor: Number(inv.subtotal_minor),
    discountMinor: Number(inv.discount_minor),
    taxPercent: Number(inv.tax_percent),
    taxMinor: Number(inv.tax_minor),
    totalMinor: Number(inv.total_minor),
    amountPaidMinor: Number(inv.amount_paid_minor),
    notes: inv.notes,
    business: {
      name: inv.business_name,
      slug: inv.business_slug,
      address: inv.business_address,
      email: inv.business_email,
      phone: inv.business_phone,
    },
    lines: lines.map((l: any) => ({
      description: l.description,
      quantity: l.quantity,
      unitPriceMinor: Number(l.unit_price_minor),
      lineTotalMinor: Number(l.line_total_minor),
    })),
    payments: payments.map((p: any) => ({
      amountMinor: Number(p.amount_minor),
      paidAt: p.paid_at,
      method: p.method,
      note: p.note,
    })),
  };
}
