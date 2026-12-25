import { Hono } from "hono";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import {
  invoiceSchema,
  paymentSchema,
  calculateInvoiceTotals,
  formatIDR,
} from "@tandausaha/shared";
import { requireAuth } from "../middleware/auth.js";
import { requireWorkspaceMember } from "../middleware/workspace.js";
import { query, withTransaction } from "../db/pool.js";
import { audit } from "../lib/audit.js";
import { randomToken, sha256 } from "../lib/crypto.js";
import { enforceLimit } from "../lib/entitlements.js";

export const invoiceRoutes = new Hono();
invoiceRoutes.use("*", requireAuth);

function computeTotals(
  lines: { description: string; quantity: number; unitPriceMinor: number }[],
  discountMinor: number,
  taxPercent: number,
) {
  return calculateInvoiceTotals(lines, discountMinor, taxPercent);
}

async function nextInvoiceNumber(
  tx: any,
  workspaceId: string,
  issueDate: string,
): Promise<{ number: string; seq: number }> {
  const year = new Date(issueDate).getFullYear();
  const key = `invoice-${year}`;
  // atomic increment
  const res = await tx.query(
    `INSERT INTO workspace_counters (workspace_id, key, value) VALUES ($1,$2,1)
     ON CONFLICT (workspace_id, key) DO UPDATE SET value = workspace_counters.value + 1
     RETURNING value`,
    [workspaceId, key],
  );
  const seq = Number(res.rows[0].value);
  const number = `INV-${year}-${String(seq).padStart(4, "0")}`;
  return { number, seq };
}

function mapInvoice(row: any, lines: any[] = [], payments: any[] = []) {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    customerId: row.customer_id,
    invoiceNumber: row.invoice_number,
    sequenceNumber: row.sequence_number === null ? null : Number(row.sequence_number),
    status: row.status,
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    customerAddress: row.customer_address,
    issueDate: row.issue_date,
    dueDate: row.due_date,
    currency: row.currency,
    subtotalMinor: Number(row.subtotal_minor),
    discountMinor: Number(row.discount_minor),
    taxPercent: Number(row.tax_percent),
    taxMinor: Number(row.tax_minor),
    totalMinor: Number(row.total_minor),
    amountPaidMinor: Number(row.amount_paid_minor),
    notes: row.notes,
    issuedAt: row.issued_at,
    voidedAt: row.voided_at,
    voidReason: row.void_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lines: lines.map((l: any) => ({
      id: l.id,
      description: l.description,
      quantity: l.quantity,
      unitPriceMinor: Number(l.unit_price_minor),
      lineTotalMinor: Number(l.line_total_minor),
    })),
    payments: payments.map((p: any) => ({
      id: p.id,
      amountMinor: Number(p.amount_minor),
      paidAt: p.paid_at,
      method: p.method,
      note: p.note,
    })),
  };
}

async function loadInvoice(workspaceId: string, invoiceId: string) {
  const inv = await query(`SELECT * FROM invoices WHERE id=$1 AND workspace_id=$2`, [
    invoiceId,
    workspaceId,
  ]);
  const row = inv.rows[0] as any;
  if (!row) return null;
  const lines = await query(
    `SELECT * FROM invoice_lines WHERE invoice_id=$1 ORDER BY position ASC`,
    [invoiceId],
  );
  const payments = await query(
    `SELECT * FROM invoice_payments WHERE invoice_id=$1 ORDER BY paid_at DESC`,
    [invoiceId],
  );
  return mapInvoice(row, lines.rows, payments.rows);
}

invoiceRoutes.get("/", requireWorkspaceMember(), async (c) => {
  const m = c.get("membership")!;
  const status = c.req.query("status");
  const params: unknown[] = [m.workspaceId];
  let sql = `SELECT * FROM invoices WHERE workspace_id=$1`;
  if (status) {
    params.push(status);
    sql += ` AND status=$2`;
  }
  sql += ` ORDER BY created_at DESC LIMIT 200`;
  const res = await query(sql, params);
  return c.json({ ok: true, data: res.rows.map((r: any) => mapInvoice(r)) });
});

invoiceRoutes.post("/", requireWorkspaceMember(["owner", "admin", "member"]), async (c) => {
  const m = c.get("membership")!;
  const limit = await enforceLimit(m.workspaceId, "invoices");
  if (!limit.ok)
    return c.json(
      {
        ok: false,
        error: {
          message: `Batas invoice bulan ini untuk paket ${limit.plan.name} tercapai (${limit.limit}).`,
        },
      },
      403,
    );
  const parsed = invoiceSchema.safeParse(await c.req.json());
  if (!parsed.success)
    return c.json(
      {
        ok: false,
        error: { message: "Data invoice tidak valid.", details: parsed.error.flatten() },
      },
      400,
    );
  const d = parsed.data;
  const totals = computeTotals(d.lines, d.discountMinor, d.taxPercent);
  const id = crypto.randomUUID();
  await withTransaction(async (tx) => {
    await tx.query(
      `INSERT INTO invoices (id, workspace_id, customer_id, status, customer_name, customer_email, customer_address, issue_date, due_date, currency, subtotal_minor, discount_minor, tax_percent, tax_minor, total_minor, notes, created_by)
       VALUES ($1,$2,$3,'draft',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        id,
        m.workspaceId,
        d.customerId ?? null,
        d.customerName,
        d.customerEmail ?? "",
        d.customerAddress ?? "",
        d.issueDate,
        d.dueDate,
        d.currency ?? "IDR",
        totals.subtotalMinor,
        totals.discountMinor,
        d.taxPercent,
        totals.taxMinor,
        totals.totalMinor,
        d.notes ?? "",
        c.get("user")!.id,
      ],
    );
    for (let i = 0; i < d.lines.length; i++) {
      const line = d.lines[i]!;
      await tx.query(
        `INSERT INTO invoice_lines (invoice_id, position, description, quantity, unit_price_minor, line_total_minor) VALUES ($1,$2,$3,$4,$5,$6)`,
        [
          id,
          i,
          line.description,
          line.quantity,
          line.unitPriceMinor,
          line.quantity * line.unitPriceMinor,
        ],
      );
    }
  });
  const inv = await loadInvoice(m.workspaceId, id);
  await audit({
    actorUserId: c.get("user")!.id,
    workspaceId: m.workspaceId,
    action: "invoice.create",
    entityType: "invoice",
    entityId: id,
  });
  return c.json({ ok: true, data: inv }, 201);
});

invoiceRoutes.get("/:invoiceId", requireWorkspaceMember(), async (c) => {
  const m = c.get("membership")!;
  const inv = await loadInvoice(m.workspaceId, c.req.param("invoiceId"));
  if (!inv) return c.json({ ok: false, error: { message: "Invoice tidak ditemukan." } }, 404);
  return c.json({ ok: true, data: inv });
});

invoiceRoutes.put(
  "/:invoiceId",
  requireWorkspaceMember(["owner", "admin", "member"]),
  async (c) => {
    const m = c.get("membership")!;
    const invoiceId = c.req.param("invoiceId");
    const parsed = invoiceSchema.safeParse(await c.req.json());
    if (!parsed.success)
      return c.json(
        {
          ok: false,
          error: { message: "Data invoice tidak valid.", details: parsed.error.flatten() },
        },
        400,
      );
    const d = parsed.data;
    const totals = computeTotals(d.lines, d.discountMinor, d.taxPercent);
    const updated = await withTransaction(async (tx) => {
      const cur = await tx.query(
        `SELECT status, amount_paid_minor FROM invoices WHERE id=$1 AND workspace_id=$2 FOR UPDATE`,
        [invoiceId, m.workspaceId],
      );
      const row = cur.rows[0] as any;
      if (!row) return null;
      if (["paid", "void"].includes(row.status))
        throw new Error("Invoice yang sudah lunas/void tidak bisa diubah.");
      const amountPaid = Number(row.amount_paid_minor);
      let status = row.status;
      if (status !== "draft") {
        // recompute status based on payments
        if (amountPaid <= 0) status = "issued";
        else if (amountPaid < totals.totalMinor) status = "partially_paid";
        else status = "paid";
      }
      await tx.query(
        `UPDATE invoices SET customer_id=$1, customer_name=$2, customer_email=$3, customer_address=$4, issue_date=$5, due_date=$6, currency=$7,
        subtotal_minor=$8, discount_minor=$9, tax_percent=$10, tax_minor=$11, total_minor=$12, notes=$13, status=$14, updated_at=now()
       WHERE id=$15 AND workspace_id=$16`,
        [
          d.customerId ?? null,
          d.customerName,
          d.customerEmail ?? "",
          d.customerAddress ?? "",
          d.issueDate,
          d.dueDate,
          d.currency ?? "IDR",
          totals.subtotalMinor,
          totals.discountMinor,
          d.taxPercent,
          totals.taxMinor,
          totals.totalMinor,
          d.notes ?? "",
          status,
          invoiceId,
          m.workspaceId,
        ],
      );
      await tx.query(`DELETE FROM invoice_lines WHERE invoice_id=$1`, [invoiceId]);
      for (let i = 0; i < d.lines.length; i++) {
        const line = d.lines[i]!;
        await tx.query(
          `INSERT INTO invoice_lines (invoice_id, position, description, quantity, unit_price_minor, line_total_minor) VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            invoiceId,
            i,
            line.description,
            line.quantity,
            line.unitPriceMinor,
            line.quantity * line.unitPriceMinor,
          ],
        );
      }
      return true;
    }).catch((e: Error) => ({ error: e.message }));
    if (updated && typeof updated === "object" && "error" in updated)
      return c.json({ ok: false, error: { message: updated.error } }, 400);
    if (!updated) return c.json({ ok: false, error: { message: "Invoice tidak ditemukan." } }, 404);
    const inv = await loadInvoice(m.workspaceId, invoiceId);
    return c.json({ ok: true, data: inv });
  },
);

invoiceRoutes.post(
  "/:invoiceId/issue",
  requireWorkspaceMember(["owner", "admin", "member"]),
  async (c) => {
    const m = c.get("membership")!;
    const invoiceId = c.req.param("invoiceId");
    const result = await withTransaction(async (tx) => {
      const cur = await tx.query(
        `SELECT * FROM invoices WHERE id=$1 AND workspace_id=$2 FOR UPDATE`,
        [invoiceId, m.workspaceId],
      );
      const inv = cur.rows[0] as any;
      if (!inv) return { notFound: true };
      if (inv.status === "void") return { error: "Invoice void tidak bisa diterbitkan." };
      if (inv.invoice_number) {
        // already issued; just ensure status
        if (inv.status === "draft")
          await tx.query(
            `UPDATE invoices SET status='issued', issued_at=COALESCE(issued_at, now()), updated_at=now() WHERE id=$1`,
            [invoiceId],
          );
        return { ok: true };
      }
      const { number, seq } = await nextInvoiceNumber(tx, m.workspaceId, inv.issue_date);
      await tx.query(
        `UPDATE invoices SET invoice_number=$1, sequence_number=$2, status='issued', issued_at=now(), updated_at=now() WHERE id=$3`,
        [number, seq, invoiceId],
      );
      return { ok: true };
    });
    if ((result as any).notFound)
      return c.json({ ok: false, error: { message: "Invoice tidak ditemukan." } }, 404);
    if ((result as any).error)
      return c.json({ ok: false, error: { message: (result as any).error } }, 400);
    await audit({
      actorUserId: c.get("user")!.id,
      workspaceId: m.workspaceId,
      action: "invoice.issue",
      entityType: "invoice",
      entityId: invoiceId,
    });
    return c.json({ ok: true, data: await loadInvoice(m.workspaceId, invoiceId) });
  },
);

invoiceRoutes.post("/:invoiceId/void", requireWorkspaceMember(["owner", "admin"]), async (c) => {
  const m = c.get("membership")!;
  const invoiceId = c.req.param("invoiceId");
  const body = ((await c.req.json().catch(() => ({}))) as any) as any;
  const reason = String((body as any).reason ?? "").slice(0, 500);
  const res = await query(
    `UPDATE invoices SET status='void', voided_at=now(), void_reason=$1, updated_at=now() WHERE id=$2 AND workspace_id=$3 AND status <> 'void' RETURNING id`,
    [reason, invoiceId, m.workspaceId],
  );
  if (!res.rowCount)
    return c.json(
      { ok: false, error: { message: "Invoice tidak ditemukan atau sudah void." } },
      404,
    );
  await audit({
    actorUserId: c.get("user")!.id,
    workspaceId: m.workspaceId,
    action: "invoice.void",
    entityType: "invoice",
    entityId: invoiceId,
    metadata: { reason },
  });
  return c.json({ ok: true, data: await loadInvoice(m.workspaceId, invoiceId) });
});

invoiceRoutes.post(
  "/:invoiceId/duplicate",
  requireWorkspaceMember(["owner", "admin", "member"]),
  async (c) => {
    const m = c.get("membership")!;
    const invoiceId = c.req.param("invoiceId");
    const limit = await enforceLimit(m.workspaceId, "invoices");
    if (!limit.ok)
      return c.json(
        {
          ok: false,
          error: {
            message: `Batas invoice bulan ini untuk paket ${limit.plan.name} tercapai (${limit.limit}).`,
          },
        },
        403,
      );
    const source = await loadInvoice(m.workspaceId, invoiceId);
    if (!source) return c.json({ ok: false, error: { message: "Invoice tidak ditemukan." } }, 404);
    const newId = crypto.randomUUID();
    const today = new Date().toISOString().slice(0, 10);
    await withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO invoices (id, workspace_id, customer_id, status, customer_name, customer_email, customer_address, issue_date, due_date, currency, subtotal_minor, discount_minor, tax_percent, tax_minor, total_minor, notes, created_by)
       VALUES ($1,$2,$3,'draft',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [
          newId,
          m.workspaceId,
          source.customerId,
          source.customerName,
          source.customerEmail,
          source.customerAddress,
          today,
          today,
          source.currency,
          source.subtotalMinor,
          source.discountMinor,
          source.taxPercent,
          source.taxMinor,
          source.totalMinor,
          source.notes,
          c.get("user")!.id,
        ],
      );
      for (let i = 0; i < source.lines.length; i++) {
        const line = source.lines[i]!;
        await tx.query(
          `INSERT INTO invoice_lines (invoice_id, position, description, quantity, unit_price_minor, line_total_minor) VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            newId,
            i,
            line.description,
            line.quantity,
            line.unitPriceMinor,
            line.quantity * line.unitPriceMinor,
          ],
        );
      }
    });
    await audit({
      actorUserId: c.get("user")!.id,
      workspaceId: m.workspaceId,
      action: "invoice.duplicate",
      entityType: "invoice",
      entityId: newId,
      metadata: { sourceInvoiceId: invoiceId },
    });
    return c.json({ ok: true, data: await loadInvoice(m.workspaceId, newId) }, 201);
  },
);

invoiceRoutes.post(
  "/:invoiceId/payments",
  requireWorkspaceMember(["owner", "admin", "member"]),
  async (c) => {
    const m = c.get("membership")!;
    const invoiceId = c.req.param("invoiceId");
    const parsed = paymentSchema.safeParse(await c.req.json());
    if (!parsed.success)
      return c.json(
        {
          ok: false,
          error: { message: "Data pembayaran tidak valid.", details: parsed.error.flatten() },
        },
        400,
      );
    const d = parsed.data;
    const result = await withTransaction(async (tx) => {
      const cur = await tx.query(
        `SELECT * FROM invoices WHERE id=$1 AND workspace_id=$2 FOR UPDATE`,
        [invoiceId, m.workspaceId],
      );
      const inv = cur.rows[0] as any;
      if (!inv) return { notFound: true };
      if (inv.status === "draft" || inv.status === "void")
        return { error: "Pembayaran hanya bisa dicatat untuk invoice yang sudah diterbitkan." };
      const amountPaid = Number(inv.amount_paid_minor) + d.amountMinor;
      const total = Number(inv.total_minor);
      let status = inv.status;
      if (amountPaid <= 0) status = "issued";
      else if (amountPaid < total) status = "partially_paid";
      else status = "paid";
      await tx.query(
        `INSERT INTO invoice_payments (invoice_id, workspace_id, amount_minor, paid_at, method, note, recorded_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          invoiceId,
          m.workspaceId,
          d.amountMinor,
          d.paidAt,
          d.method,
          d.note ?? "",
          c.get("user")!.id,
        ],
      );
      await tx.query(
        `UPDATE invoices SET amount_paid_minor=$1, status=$2, updated_at=now() WHERE id=$3`,
        [amountPaid, status, invoiceId],
      );
      return { ok: true };
    });
    if ((result as any).notFound)
      return c.json({ ok: false, error: { message: "Invoice tidak ditemukan." } }, 404);
    if ((result as any).error)
      return c.json({ ok: false, error: { message: (result as any).error } }, 400);
    await audit({
      actorUserId: c.get("user")!.id,
      workspaceId: m.workspaceId,
      action: "invoice.payment.record",
      entityType: "invoice",
      entityId: invoiceId,
      metadata: { amountMinor: d.amountMinor },
    });
    return c.json({ ok: true, data: await loadInvoice(m.workspaceId, invoiceId) });
  },
);

invoiceRoutes.post(
  "/:invoiceId/public-link",
  requireWorkspaceMember(["owner", "admin", "member"]),
  async (c) => {
    const m = c.get("membership")!;
    const invoiceId = c.req.param("invoiceId");
    const inv = await query(`SELECT id FROM invoices WHERE id=$1 AND workspace_id=$2`, [
      invoiceId,
      m.workspaceId,
    ]);
    if (!inv.rowCount)
      return c.json({ ok: false, error: { message: "Invoice tidak ditemukan." } }, 404);
    const token = randomToken(24);
    await query(
      `INSERT INTO invoice_public_tokens (invoice_id, token_hash, created_by) VALUES ($1,$2,$3)`,
      [invoiceId, sha256(token), c.get("user")!.id],
    );
    await audit({
      actorUserId: c.get("user")!.id,
      workspaceId: m.workspaceId,
      action: "invoice.public_link.create",
      entityType: "invoice",
      entityId: invoiceId,
    });
    const { config } = await import("../config.js");
    return c.json({
      ok: true,
      data: { token, url: `${config.appBaseUrl.replace(/\/$/, "")}/invoice/${token}` },
    });
  },
);

invoiceRoutes.post(
  "/:invoiceId/public-link/revoke",
  requireWorkspaceMember(["owner", "admin"]),
  async (c) => {
    const m = c.get("membership")!;
    const invoiceId = c.req.param("invoiceId");
    await query(
      `UPDATE invoice_public_tokens SET revoked_at=now() WHERE invoice_id=$1 AND revoked_at IS NULL AND EXISTS (SELECT 1 FROM invoices i WHERE i.id=$1 AND i.workspace_id=$2)`,
      [invoiceId, m.workspaceId],
    );
    await audit({
      actorUserId: c.get("user")!.id,
      workspaceId: m.workspaceId,
      action: "invoice.public_link.revoke",
      entityType: "invoice",
      entityId: invoiceId,
    });
    return c.json({ ok: true, data: { revoked: true } });
  },
);

invoiceRoutes.get("/:invoiceId/pdf", requireWorkspaceMember(), async (c) => {
  const m = c.get("membership")!;
  const invoiceId = c.req.param("invoiceId");
  const inv = await loadInvoice(m.workspaceId, invoiceId);
  if (!inv) return c.json({ ok: false, error: { message: "Invoice tidak ditemukan." } }, 404);
  const biz = await query(
    `SELECT name, address, email, phone FROM business_profiles WHERE workspace_id=$1`,
    [m.workspaceId],
  );
  const business = (biz.rows[0] as any) ?? {
    name: m.workspaceName,
    address: "",
    email: "",
    phone: "",
  };

  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]); // A4
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const { height } = page.getSize();
  let y = height - 50;
  const draw = (text: string, x: number, size = 10, f = font, color = rgb(0.1, 0.1, 0.1)) => {
    page.drawText(String(text ?? ""), { x, y, size, font: f, color });
  };

  draw(business.name || "TandaUsaha", 50, 18, bold);
  y -= 18;
  draw(business.address || "", 50, 9);
  y -= 12;
  draw([business.email, business.phone].filter(Boolean).join(" | "), 50, 9);
  y -= 30;
  draw("INVOICE", 50, 20, bold, rgb(0.1, 0.35, 0.2));
  y -= 16;
  draw(`Nomor: ${inv.invoiceNumber ?? "(draft)"}`, 50, 10);
  y -= 14;
  draw(`Status: ${inv.status}`, 50, 10);
  y -= 14;
  draw(`Tanggal terbit: ${inv.issueDate}`, 50, 10);
  y -= 14;
  draw(`Jatuh tempo: ${inv.dueDate}`, 50, 10);

  y -= 24;
  draw("Tagihan kepada:", 50, 10, bold);
  y -= 14;
  draw(inv.customerName, 50, 10);
  y -= 14;
  draw(inv.customerEmail || "", 50, 9);
  y -= 14;
  draw(inv.customerAddress || "", 50, 9);

  y -= 24;
  draw("Deskripsi", 50, 9, bold);
  draw("Qty", 320, 9, bold);
  draw("Harga", 370, 9, bold);
  draw("Jumlah", 470, 9, bold);
  y -= 8;
  page.drawLine({
    start: { x: 50, y },
    end: { x: 545, y },
    thickness: 0.5,
    color: rgb(0.7, 0.7, 0.7),
  });
  y -= 14;
  for (const line of inv.lines) {
    if (y < 120) {
      y = 120;
      break;
    } // simple single-page guard
    draw(line.description.slice(0, 45), 50, 9);
    draw(String(line.quantity), 320, 9);
    draw(formatIDR(line.unitPriceMinor), 370, 9);
    draw(formatIDR(line.lineTotalMinor), 470, 9);
    y -= 14;
  }
  y -= 8;
  page.drawLine({
    start: { x: 350, y },
    end: { x: 545, y },
    thickness: 0.5,
    color: rgb(0.7, 0.7, 0.7),
  });
  y -= 16;
  draw("Subtotal", 370, 9);
  draw(formatIDR(inv.subtotalMinor), 470, 9);
  y -= 14;
  draw("Diskon", 370, 9);
  draw(`-${formatIDR(inv.discountMinor)}`, 470, 9);
  y -= 14;
  draw(`Pajak (${inv.taxPercent}%)`, 370, 9);
  draw(formatIDR(inv.taxMinor), 470, 9);
  y -= 16;
  draw("Total", 370, 11, bold);
  draw(formatIDR(inv.totalMinor), 470, 11, bold);
  y -= 14;
  draw("Dibayar", 370, 9);
  draw(formatIDR(inv.amountPaidMinor), 470, 9);
  y -= 14;
  draw("Sisa", 370, 9, bold);
  draw(formatIDR(Math.max(0, inv.totalMinor - inv.amountPaidMinor)), 470, 9, bold);

  if (inv.notes) {
    y -= 30;
    draw("Catatan:", 50, 9, bold);
    y -= 14;
    draw(inv.notes.slice(0, 120), 50, 9);
  }
  y = 50;
  draw(
    "Dokumen ini dibuat oleh TandaUsaha. Ini bukan faktur pajak dan bukan tanda tangan elektronik.",
    50,
    8,
    font,
    rgb(0.4, 0.4, 0.4),
  );

  const bytes = await pdf.save();
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${inv.invoiceNumber ?? "invoice-draft"}.pdf"`,
    },
  });
});
