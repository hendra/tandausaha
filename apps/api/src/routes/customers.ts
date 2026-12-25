import { Hono } from "hono";
import { customerSchema } from "@tandausaha/shared";
import { requireAuth } from "../middleware/auth.js";
import { requireWorkspaceMember } from "../middleware/workspace.js";
import { query } from "../db/pool.js";

export const customerRoutes = new Hono();
customerRoutes.use("*", requireAuth);

customerRoutes.get("/", requireWorkspaceMember(), async (c) => {
  const m = c.get("membership")!;
  const q = (c.req.query("q") ?? "").trim();
  const params: unknown[] = [m.workspaceId];
  let sql = `SELECT * FROM customers WHERE workspace_id=$1`;
  if (q) {
    params.push(`%${q}%`);
    sql += ` AND (name ILIKE $2 OR email ILIKE $2 OR phone ILIKE $2)`;
  }
  sql += ` ORDER BY created_at DESC LIMIT 200`;
  const res = await query(sql, params);
  return c.json({ ok: true, data: res.rows.map(mapCustomer) });
});

customerRoutes.post("/", requireWorkspaceMember(["owner", "admin", "member"]), async (c) => {
  const m = c.get("membership")!;
  const parsed = customerSchema.safeParse(await c.req.json());
  if (!parsed.success)
    return c.json(
      { ok: false, error: { message: "Data tidak valid.", details: parsed.error.flatten() } },
      400,
    );
  const d = parsed.data;
  const res = await query(
    `INSERT INTO customers (workspace_id, name, email, phone, address, notes) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [m.workspaceId, d.name, d.email ?? "", d.phone ?? "", d.address ?? "", d.notes ?? ""],
  );
  return c.json({ ok: true, data: mapCustomer(res.rows[0]) }, 201);
});

customerRoutes.put(
  "/:customerId",
  requireWorkspaceMember(["owner", "admin", "member"]),
  async (c) => {
    const m = c.get("membership")!;
    const id = c.req.param("customerId");
    const parsed = customerSchema.safeParse(await c.req.json());
    if (!parsed.success)
      return c.json(
        { ok: false, error: { message: "Data tidak valid.", details: parsed.error.flatten() } },
        400,
      );
    const d = parsed.data;
    const res = await query(
      `UPDATE customers SET name=$1,email=$2,phone=$3,address=$4,notes=$5,updated_at=now() WHERE id=$6 AND workspace_id=$7 RETURNING *`,
      [d.name, d.email ?? "", d.phone ?? "", d.address ?? "", d.notes ?? "", id, m.workspaceId],
    );
    if (!res.rowCount)
      return c.json({ ok: false, error: { message: "Pelanggan tidak ditemukan." } }, 404);
    return c.json({ ok: true, data: mapCustomer(res.rows[0]) });
  },
);

customerRoutes.delete("/:customerId", requireWorkspaceMember(["owner", "admin"]), async (c) => {
  const m = c.get("membership")!;
  await query(`DELETE FROM customers WHERE id=$1 AND workspace_id=$2`, [
    c.req.param("customerId"),
    m.workspaceId,
  ]);
  return c.json({ ok: true, data: { deleted: true } });
});

function mapCustomer(row: any) {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    address: row.address,
    notes: row.notes,
    createdAt: row.created_at,
  };
}
