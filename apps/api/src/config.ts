import "dotenv/config";

function env(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined) throw new Error(`Missing env: ${name}`);
  return value;
}

function optional(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v : undefined;
}

function bool(name: string, fallback: boolean): boolean {
  const v = process.env[name];
  if (v === undefined) return fallback;
  return ["1", "true", "yes", "on"].includes(v.toLowerCase());
}

function int(name: string, fallback: number): number {
  const v = process.env[name];
  if (!v) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export const config = {
  nodeEnv: env("NODE_ENV", "development"),
  isProd: env("NODE_ENV", "development") === "production",
  appBaseUrl: env("APP_BASE_URL", "http://localhost:4321"),
  dashboardBaseUrl: env("DASHBOARD_BASE_URL", "http://localhost:5173"),
  apiBaseUrl: env("API_BASE_URL", "http://localhost:3001"),
  port: int("API_PORT", 3001),
  host: env("API_HOST", "0.0.0.0"),
  corsOrigins: env("CORS_ORIGINS", "http://localhost:4321,http://localhost:5173")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),

  // Database (Supabase Postgres / pooled connection / Hyperdrive-provided connection string)
  databaseUrl: env("DATABASE_URL", "postgres://tandausaha:tandausaha@localhost:5432/tandausaha"),
  databaseSsl: bool("DATABASE_SSL", false),

  // Supabase Auth / project
  supabaseUrl: optional("SUPABASE_URL"),
  supabaseAnonKey: optional("SUPABASE_ANON_KEY"),
  supabaseServiceRoleKey: optional("SUPABASE_SERVICE_ROLE_KEY"),
  // Optional JWT secret for local/test verification fallback (never expose to browser)
  supabaseJwtSecret: optional("SUPABASE_JWT_SECRET"),

  // Storage (tigris | local-s3 | local)
  storageDriver: env("STORAGE_DRIVER", "local"),
  localStoragePath: env("LOCAL_STORAGE_PATH", ".data/uploads"),
  localStoragePublicUrl: env("LOCAL_STORAGE_PUBLIC_URL", "http://localhost:3001/uploads"),

  // Tigris / S3-compatible object storage
  tigrisEndpoint: optional("TIGRIS_ENDPOINT"),
  tigrisRegion: env("TIGRIS_REGION", "auto"),
  tigrisBucket: env("TIGRIS_BUCKET", "tandausaha"),
  tigrisAccessKeyId: optional("TIGRIS_ACCESS_KEY_ID"),
  tigrisSecretAccessKey: optional("TIGRIS_SECRET_ACCESS_KEY"),
  tigrisPublicBaseUrl: optional("TIGRIS_PUBLIC_BASE_URL"), // optional CDN/base for public objects

  // Email (optional)
  smtpHost: optional("SMTP_HOST"),
  smtpPort: int("SMTP_PORT", 1025),
  smtpSecure: bool("SMTP_SECURE", false),
  smtpUser: optional("SMTP_USER"),
  smtpPass: optional("SMTP_PASS"),
  emailFrom: env("EMAIL_FROM", "TandaUsaha <no-reply@localhost>"),

  // WhatsApp / billing
  whatsappProvider: env("WHATSAPP_PROVIDER", "mock"),
  whatsappWebhookSecret: env("WHATSAPP_WEBHOOK_SECRET", "dev-webhook-secret"),
  whatsappApiBaseUrl: optional("WHATSAPP_API_BASE_URL"),
  whatsappApiToken: optional("WHATSAPP_API_TOKEN"),
  whatsappPhoneNumberId: optional("WHATSAPP_PHONE_NUMBER_ID"),
  billingProvider: env("BILLING_PROVIDER", "mock"),
  platformAdminEmail: optional("PLATFORM_ADMIN_EMAIL"),
};
