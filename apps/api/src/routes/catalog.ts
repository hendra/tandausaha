import { Hono } from "hono";
import { catalogItemSchema } from "@tandausaha/shared";
import { requireAuth } from "../middleware/auth.js";
import { requireWorkspaceMember } from "../middleware/workspace.js";
import { query } from "../db/pool.js";
import { saveUpload, isAllowedImage } from "../lib/storage.js";
import { enforceLimit } from "../lib/entitlements.js";

export const catalogRoutes = new Hono();
catalogRoutes.use("*", requireAuth);

catalogRoutes.get("/", requireWorkspaceMember(), async (c) => {
  const m = c.get("membership")!;
  const res = await query(
    `SELECT * FROM catalog_items WHERE workspace_id=$1 ORDER BY sort_order ASC, created_at DESC`,
    [m.workspaceId],
  );
  return c.json({ ok: true, data: res.rows.map(mapItem) });
});

catalogRoutes.post("/", requireWorkspaceMember(["owner", "admin"]), async (c) => {
  const m = c.get("membership")!;
  const limit = await enforceLimit(m.workspaceId, "catalog");
  if (!limit.ok)
    return c.json(
      {
        ok: false,
        error: {
          message:
            limit.limit >= 999999
              ? `Batas katalog paket ${limit.plan.name} tercapai.`
              : `Batas katalog paket ${limit.plan.name} tercapai (${limit.limit} item).`,
        },
      },
      403,
    );
  const body = await c.req.json();
  const parsed = catalogItemSchema.safeParse(body);
  if (!parsed.success)
    return c.json(
      { ok: false, error: { message: "Data tidak valid.", details: parsed.error.flatten() } },
      400,
    );
  const d = parsed.data;
  const res = await query(
    `INSERT INTO catalog_items (workspace_id, name, description, price_minor, is_active)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [m.workspaceId, d.name, d.description ?? "", d.priceMinor ?? null, d.isActive ?? true],
  );
  return c.json({ ok: true, data: mapItem(res.rows[0]) }, 201);
});

catalogRoutes.put("/:itemId", requireWorkspaceMember(["owner", "admin"]), async (c) => {
  const m = c.get("membership")!;
  const itemId = c.req.param("itemId");
  const body = await c.req.json();
  const parsed = catalogItemSchema.safeParse(body);
  if (!parsed.success)
    return c.json(
      { ok: false, error: { message: "Data tidak valid.", details: parsed.error.flatten() } },
      400,
    );
  const d = parsed.data;
  const res = await query(
    `UPDATE catalog_items SET name=$1, description=$2, price_minor=$3, is_active=$4, updated_at=now()
     WHERE id=$5 AND workspace_id=$6 RETURNING *`,
    [d.name, d.description ?? "", d.priceMinor ?? null, d.isActive ?? true, itemId, m.workspaceId],
  );
  if (!res.rowCount) return c.json({ ok: false, error: { message: "Item tidak ditemukan." } }, 404);
  return c.json({ ok: true, data: mapItem(res.rows[0]) });
});

catalogRoutes.post("/:itemId/image", requireWorkspaceMember(["owner", "admin"]), async (c) => {
  const m = c.get("membership")!;
  const itemId = c.req.param("itemId");
  const body = await c.req.parseBody();
  const file = body["file"];
  if (!(file instanceof File) || !isAllowedImage(file))
    return c.json(
      { ok: false, error: { message: "Gambar tidak valid (jpg/png/webp/gif, maks 1MB)." } },
      400,
    );
  const stored = await saveUpload(file, `workspaces/${m.workspaceId}/catalog`, { isPublic: true });
  const res = await query(
    `UPDATE catalog_items SET image_key=$1, image_url=$2, updated_at=now() WHERE id=$3 AND workspace_id=$4 RETURNING *`,
    [stored.key, stored.url, itemId, m.workspaceId],
  );
  if (!res.rowCount) return c.json({ ok: false, error: { message: "Item tidak ditemukan." } }, 404);
  return c.json({ ok: true, data: mapItem(res.rows[0]) });
});

catalogRoutes.delete("/:itemId", requireWorkspaceMember(["owner", "admin"]), async (c) => {
  const m = c.get("membership")!;
  const itemId = c.req.param("itemId");
  await query(`DELETE FROM catalog_items WHERE id=$1 AND workspace_id=$2`, [itemId, m.workspaceId]);
  return c.json({ ok: true, data: { deleted: true } });
});

function mapItem(row: any) {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    description: row.description,
    priceMinor: row.price_minor === null ? null : Number(row.price_minor),
    imageUrl: row.image_url,
    isActive: row.is_active,
    sortOrder: row.sort_order,
  };
}
