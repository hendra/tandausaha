import { Hono } from "hono";
import { requireAuth } from "../middleware/auth.js";
import { requireWorkspaceMember } from "../middleware/workspace.js";
import { query, withTransaction } from "../db/pool.js";
import { audit } from "../lib/audit.js";
import { config } from "../config.js";
import { createHmac } from "node:crypto";
import { enforceLimit } from "../lib/entitlements.js";

export function verifySignature(
  secret: string,
  rawBody: string,
  signatureHeader: string | undefined,
): boolean {
  if (!signatureHeader) return false;
  const expected = "sha256=" + createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  if (a.length !== b.length) return false;
  // timing-safe compare
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

export const whatsappRoutes = new Hono();
whatsappRoutes.use("*", requireAuth);

whatsappRoutes.get("/integration", requireWorkspaceMember(), async (c) => {
  const m = c.get("membership")!;
  const res = await query(`SELECT * FROM whatsapp_integrations WHERE workspace_id=$1`, [
    m.workspaceId,
  ]);
  const row = res.rows[0] as any;
  return c.json({
    ok: true,
    data: row
      ? mapIntegration(row)
      : {
          workspaceId: m.workspaceId,
          provider: "mock",
          status: "not_configured",
          displayPhoneNumber: "",
          businessAccountName: "",
          config: {},
        },
  });
});

whatsappRoutes.put("/integration", requireWorkspaceMember(["owner", "admin"]), async (c) => {
  const m = c.get("membership")!;
  const body = ((await c.req.json().catch(() => ({}))) as any) as any;
  const provider = body.provider === "meta" ? "meta" : "mock";
  const displayPhoneNumber = String(body.displayPhoneNumber ?? "").slice(0, 30);
  const businessAccountName = String(body.businessAccountName ?? "").slice(0, 120);
  // Never mark active without real credentials; meta stays pending.
  let status = "mock_active";
  if (provider === "meta") {
    status = config.whatsappApiToken && config.whatsappPhoneNumberId ? "pending" : "not_configured";
  }
  const safeConfig = {
    webhookConfigured: false,
    note:
      provider === "meta"
        ? "Koneksi WhatsApp Business Platform memerlukan kredensial provider, persetujuan Meta, dan verifikasi webhook. Belum aktif."
        : "Mode mock lokal untuk pengembangan. Tidak mengirim pesan nyata.",
  };
  const res = await query(
    `INSERT INTO whatsapp_integrations (workspace_id, provider, status, display_phone_number, business_account_name, config)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (workspace_id) DO UPDATE SET provider=EXCLUDED.provider, status=EXCLUDED.status, display_phone_number=EXCLUDED.display_phone_number, business_account_name=EXCLUDED.business_account_name, config=EXCLUDED.config, updated_at=now()
     RETURNING *`,
    [
      m.workspaceId,
      provider,
      status,
      displayPhoneNumber,
      businessAccountName,
      JSON.stringify(safeConfig),
    ],
  );
  await audit({
    actorUserId: c.get("user")!.id,
    workspaceId: m.workspaceId,
    action: "whatsapp.integration.update",
    entityType: "whatsapp_integration",
    entityId: (res.rows[0] as any).id,
    metadata: { provider, status },
  });
  return c.json({ ok: true, data: mapIntegration(res.rows[0]) });
});

whatsappRoutes.get("/conversations", requireWorkspaceMember(), async (c) => {
  const m = c.get("membership")!;
  const res = await query(
    `SELECT * FROM whatsapp_conversations WHERE workspace_id=$1 ORDER BY last_message_at DESC LIMIT 100`,
    [m.workspaceId],
  );
  return c.json({ ok: true, data: res.rows.map(mapConv) });
});

whatsappRoutes.post(
  "/conversations",
  requireWorkspaceMember(["owner", "admin", "member"]),
  async (c) => {
    const m = c.get("membership")!;
    const body = ((await c.req.json().catch(() => ({}))) as any) as any;
    const customerName = String(body.customerName ?? "").slice(0, 120);
    const customerPhone = String(body.customerPhone ?? "")
      .replace(/[^0-9+]/g, "")
      .slice(0, 30);
    if (!customerPhone)
      return c.json({ ok: false, error: { message: "Nomor telepon pelanggan diperlukan." } }, 400);
    const res = await query(
      `INSERT INTO whatsapp_conversations (workspace_id, customer_name, customer_phone) VALUES ($1,$2,$3) RETURNING *`,
      [m.workspaceId, customerName, customerPhone],
    );
    return c.json({ ok: true, data: mapConv(res.rows[0]) }, 201);
  },
);

whatsappRoutes.get(
  "/conversations/:conversationId/messages",
  requireWorkspaceMember(),
  async (c) => {
    const m = c.get("membership")!;
    const convId = c.req.param("conversationId");
    const conv = await query(
      `SELECT id FROM whatsapp_conversations WHERE id=$1 AND workspace_id=$2`,
      [convId, m.workspaceId],
    );
    if (!conv.rowCount)
      return c.json({ ok: false, error: { message: "Percakapan tidak ditemukan." } }, 404);
    const res = await query(
      `SELECT * FROM whatsapp_messages WHERE conversation_id=$1 AND workspace_id=$2 ORDER BY created_at ASC LIMIT 500`,
      [convId, m.workspaceId],
    );
    return c.json({ ok: true, data: res.rows.map(mapMsg) });
  },
);

whatsappRoutes.post(
  "/conversations/:conversationId/messages",
  requireWorkspaceMember(["owner", "admin", "member"]),
  async (c) => {
    const m = c.get("membership")!;
    const convId = c.req.param("conversationId");
    const body = ((await c.req.json().catch(() => ({}))) as any) as any;
    const text = String(body.body ?? "")
      .trim()
      .slice(0, 2000);
    if (!text) return c.json({ ok: false, error: { message: "Pesan tidak boleh kosong." } }, 400);
    const conv = await query(
      `SELECT id, customer_phone FROM whatsapp_conversations WHERE id=$1 AND workspace_id=$2`,
      [convId, m.workspaceId],
    );
    const row = conv.rows[0] as any;
    if (!row) return c.json({ ok: false, error: { message: "Percakapan tidak ditemukan." } }, 404);

    const integration = await query(
      `SELECT provider, status FROM whatsapp_integrations WHERE workspace_id=$1`,
      [m.workspaceId],
    );
    const integ = integration.rows[0] as any;
    const provider = integ?.provider ?? "mock";
    const status = integ?.status ?? "not_configured";

    const limit = await enforceLimit(m.workspaceId, "whatsapp");
    if (!limit.ok)
      return c.json(
        {
          ok: false,
          error: { message: `Batas pesan keluar bulan ini tercapai (${limit.limit}).` },
        },
        403,
      );

    // Mock provider: store as "sent via mock" (no real delivery). Real provider: blocked unless configured.
    if (provider === "meta") {
      // Real adapter boundary: would call Meta Graph API here when configured.
      if (!config.whatsappApiToken || !config.whatsappPhoneNumberId) {
        return c.json(
          {
            ok: false,
            error: {
              message:
                "Provider WhatsApp Business Platform belum dikonfigurasi. Tidak ada pesan nyata yang dikirim.",
            },
          },
          400,
        );
      }
      // Not implemented for real send in this environment without credentials.
      return c.json(
        { ok: false, error: { message: "Pengiriman nyata belum diaktifkan di lingkungan ini." } },
        400,
      );
    }

    const res = await query(
      `INSERT INTO whatsapp_messages (workspace_id, conversation_id, direction, sender_type, body, status, metadata)
     VALUES ($1,$2,'outbound','user',$3,$4,$5) RETURNING *`,
      [
        m.workspaceId,
        convId,
        text,
        status === "mock_active" ? "mock_sent" : "stored_not_sent",
        JSON.stringify({
          provider: "mock",
          note: "Pesan disimpan di mock inbox lokal; tidak dikirim ke WhatsApp nyata.",
        }),
      ],
    );
    await query(`UPDATE whatsapp_conversations SET last_message_at=now() WHERE id=$1`, [convId]);
    return c.json({ ok: true, data: mapMsg(res.rows[0]) }, 201);
  },
);

export const whatsappWebhookRoutes = new Hono();

// Webhook (no auth cookie; signature verified)
whatsappWebhookRoutes.post("/", async (c) => {
  const rawBody = await c.req.text();
  const signature = c.req.header("x-hub-signature-256") ?? c.req.header("x-webhook-signature");
  if (!verifySignature(config.whatsappWebhookSecret, rawBody, signature)) {
    return c.json({ ok: false, error: { message: "Signature webhook tidak valid." } }, 401);
  }
  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return c.json({ ok: false, error: { message: "Payload tidak valid." } }, 400);
  }

  const provider = "whatsapp";
  const eventKey = String(payload.eventId ?? payload.entry?.[0]?.id ?? payload.message?.id ?? "");
  if (!eventKey)
    return c.json({ ok: false, error: { message: "eventId diperlukan untuk idempotency." } }, 400);

  // Idempotency: insert event first
  const inserted = await query(
    `INSERT INTO webhook_events (provider, event_key, payload) VALUES ($1,$2,$3) ON CONFLICT (provider, event_key) DO NOTHING RETURNING id`,
    [provider, eventKey, JSON.stringify(payload)],
  );
  if (!inserted.rowCount) {
    return c.json({ ok: true, data: { duplicate: true } });
  }

  // Map to workspace. For mock/local, payload.workspaceId is allowed only because signature is verified.
  // For real Meta webhooks, workspace mapping should use phone_number_id metadata.
  const workspaceId = String(payload.workspaceId ?? "");
  if (!workspaceId)
    return c.json({ ok: true, data: { ignored: true, reason: "workspaceId tidak ditemukan" } });

  const phone = String(payload.from ?? payload.message?.from ?? "unknown").slice(0, 30);
  const name = String(payload.customerName ?? payload.profile?.name ?? "").slice(0, 120);
  const text = String(payload.text ?? payload.message?.text?.body ?? "").slice(0, 2000);
  if (!text) return c.json({ ok: true, data: { ignored: true, reason: "empty message" } });

  await withTransaction(async (tx) => {
    let conv = await tx.query(
      `SELECT id FROM whatsapp_conversations WHERE workspace_id=$1 AND customer_phone=$2 ORDER BY last_message_at DESC LIMIT 1`,
      [workspaceId, phone],
    );
    let convId = (conv.rows[0] as any)?.id;
    if (!convId) {
      const created = await tx.query(
        `INSERT INTO whatsapp_conversations (workspace_id, customer_name, customer_phone) VALUES ($1,$2,$3) RETURNING id`,
        [workspaceId, name, phone],
      );
      convId = (created.rows[0] as any).id;
    }
    await tx.query(
      `INSERT INTO whatsapp_messages (workspace_id, conversation_id, direction, sender_type, body, provider_message_id, status, metadata)
       VALUES ($1,$2,'inbound','customer',$3,$4,'received',$5)`,
      [
        workspaceId,
        convId,
        text,
        String(payload.message?.id ?? eventKey),
        JSON.stringify({ provider }),
      ],
    );
    await tx.query(
      `UPDATE whatsapp_conversations SET last_message_at=now(), customer_name=COALESCE(NULLIF($2,''), customer_name) WHERE id=$1`,
      [convId, name],
    );
    await tx.query(`UPDATE webhook_events SET workspace_id=$1 WHERE provider=$2 AND event_key=$3`, [
      workspaceId,
      provider,
      eventKey,
    ]);
  });

  return c.json({ ok: true, data: { received: true } });
});

function mapIntegration(row: any) {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    provider: row.provider,
    status: row.status,
    displayPhoneNumber: row.display_phone_number,
    businessAccountName: row.business_account_name,
    config: row.config,
    lastError: row.last_error,
  };
}
function mapConv(row: any) {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    lastMessageAt: row.last_message_at,
    status: row.status,
  };
}
function mapMsg(row: any) {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    direction: row.direction,
    senderType: row.sender_type,
    body: row.body,
    status: row.status,
    createdAt: row.created_at,
    metadata: row.metadata,
  };
}
