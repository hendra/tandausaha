import { Hono } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { config } from "./config.js";
import { authMiddleware } from "./middleware/auth.js";
import { authRoutes } from "./routes/auth.js";
import { workspaceRoutes } from "./routes/workspaces.js";
import { businessRoutes } from "./routes/business.js";
import { catalogRoutes } from "./routes/catalog.js";
import { publicRoutes } from "./routes/public.js";
import { customerRoutes } from "./routes/customers.js";
import { invoiceRoutes } from "./routes/invoices.js";
import { verificationRoutes } from "./routes/verification.js";
import { whatsappRoutes, whatsappWebhookRoutes } from "./routes/whatsapp.js";
import { billingRoutes } from "./routes/billing.js";
import { adminRoutes } from "./routes/admin.js";
import { claimRoutes } from "./routes/claims.js";
import { query } from "./db/pool.js";

export const app = new Hono();

const defaultSecureHeaders = secureHeaders();
const publicMediaSecureHeaders = secureHeaders({ crossOriginResourcePolicy: "cross-origin" });
app.use("*", (c, next) =>
  c.req.path.startsWith("/api/public/media/") ||
  /^\/api\/public\/business\/[^/]+\/qr\.svg$/.test(c.req.path)
    ? publicMediaSecureHeaders(c, next)
    : defaultSecureHeaders(c, next),
);
app.use(
  "*",
  cors({
    origin: (origin) => (config.corsOrigins.includes(origin) ? origin : ""),
    credentials: true,
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-Workspace-Id", "X-Request-Id"],
  }),
);

// CSRF mitigation: for unsafe browser requests, require allowed Origin.
app.use("*", async (c, next) => {
  const method = c.req.method.toUpperCase();
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return next();
  // Webhooks are server-to-server and verified by signature.
  if (c.req.path.startsWith("/api/webhooks/")) return next();
  const origin = c.req.header("origin");
  if (!origin) return next();
  if (!config.corsOrigins.includes(origin)) {
    return c.json({ ok: false, error: { message: "Origin tidak diizinkan." } }, 403);
  }
  return next();
});

// Only authenticate routes that use session/user context, and prevent caching of authenticated responses.
app.use("/api/auth/*", authMiddleware, async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});
app.use("/api/workspaces/*", authMiddleware, async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});
app.use("/api/admin/*", authMiddleware, async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});
app.use("/api/claims/*", authMiddleware, async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});

app.get("/health", (c) => {
  c.header("Cache-Control", "no-store");
  return c.json({ ok: true, data: { status: "ok", service: "tandausaha-api" } });
});
app.get("/ready", async (c) => {
  c.header("Cache-Control", "no-store");
  try {
    await query("SELECT 1");
    return c.json({ ok: true, data: { status: "ready" } });
  } catch (err) {
    console.error("[ready-error]", err);
    return c.json({ ok: false, error: { message: "Database belum siap." } }, 503);
  }
});

app.route("/api/auth", authRoutes);
app.route("/api/workspaces", workspaceRoutes);
app.route("/api/workspaces/:workspaceId/business", businessRoutes);
app.route("/api/workspaces/:workspaceId/catalog", catalogRoutes);
app.route("/api/workspaces/:workspaceId/customers", customerRoutes);
app.route("/api/workspaces/:workspaceId/invoices", invoiceRoutes);
app.route("/api/workspaces/:workspaceId/verification", verificationRoutes);
app.route("/api/workspaces/:workspaceId/whatsapp", whatsappRoutes);
app.route("/api/workspaces/:workspaceId/billing", billingRoutes);
app.route("/api/admin", adminRoutes);
app.route("/api/claims", claimRoutes);
app.route("/api/public", publicRoutes);
app.route("/api/webhooks/whatsapp", whatsappWebhookRoutes);

app.notFound((c) => c.json({ ok: false, error: { message: "Tidak ditemukan." } }, 404));
app.onError((err, c) => {
  console.error("[api-error]", err);
  const message = config.isProd
    ? "Terjadi kesalahan internal."
    : err.message || "Terjadi kesalahan internal.";
  return c.json({ ok: false, error: { message } }, 500);
});
