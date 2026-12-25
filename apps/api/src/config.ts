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
  get nodeEnv() { return env("NODE_ENV", "development"); },
  get isProd() { return env("NODE_ENV", "development") === "production"; },
  get appBaseUrl() { return env("APP_BASE_URL", "http://localhost:4321"); },
  get dashboardBaseUrl() { return env("DASHBOARD_BASE_URL", "http://localhost:5173"); },
  get apiBaseUrl() { return env("API_BASE_URL", "http://localhost:3001"); },
  get port() { return int("API_PORT", 3001); },
  get host() { return env("API_HOST", "0.0.0.0"); },
  get corsOrigins() {
    return env("CORS_ORIGINS", "http://localhost:4321,http://localhost:5173")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  },

  // Database (Supabase Postgres / pooled connection / Hyperdrive-provided connection string)
  get databaseUrl() { return env("DATABASE_URL", "postgres://tandausaha:tandausaha@localhost:5432/tandausaha"); },
  get databaseSsl() { return bool("DATABASE_SSL", false); },

  // Supabase Auth / project
  get supabaseUrl() { return optional("SUPABASE_URL"); },
  get supabaseAnonKey() { return optional("SUPABASE_ANON_KEY"); },
  get supabaseServiceRoleKey() { return optional("SUPABASE_SERVICE_ROLE_KEY"); },
  // Optional JWT secret for local/test verification fallback (never expose to browser)
  get supabaseJwtSecret() { return optional("SUPABASE_JWT_SECRET"); },

  // Storage (tigris | local-s3 | local)
  get storageDriver() { return env("STORAGE_DRIVER", "local"); },
  get localStoragePath() { return env("LOCAL_STORAGE_PATH", ".data/uploads"); },
  get localStoragePublicUrl() { return env("LOCAL_STORAGE_PUBLIC_URL", "http://localhost:3001/uploads"); },

  // Tigris / S3-compatible object storage
  get tigrisEndpoint() { return optional("TIGRIS_ENDPOINT"); },
  get tigrisRegion() { return env("TIGRIS_REGION", "auto"); },
  get tigrisBucket() { return env("TIGRIS_BUCKET", "tandausaha"); },
  get tigrisAccessKeyId() { return optional("TIGRIS_ACCESS_KEY_ID"); },
  get tigrisSecretAccessKey() { return optional("TIGRIS_SECRET_ACCESS_KEY"); },
  get tigrisPublicBaseUrl() { return optional("TIGRIS_PUBLIC_BASE_URL"); }, // optional CDN/base for public objects

  // Email (optional)
  get smtpHost() { return optional("SMTP_HOST"); },
  get smtpPort() { return int("SMTP_PORT", 1025); },
  get smtpSecure() { return bool("SMTP_SECURE", false); },
  get smtpUser() { return optional("SMTP_USER"); },
  get smtpPass() { return optional("SMTP_PASS"); },
  get emailFrom() { return env("EMAIL_FROM", "TandaUsaha <no-reply@localhost>"); },

  // WhatsApp / billing
  get whatsappProvider() { return env("WHATSAPP_PROVIDER", "mock"); },
  get whatsappWebhookSecret() { return env("WHATSAPP_WEBHOOK_SECRET", "dev-webhook-secret"); },
  get whatsappApiBaseUrl() { return optional("WHATSAPP_API_BASE_URL"); },
  get whatsappApiToken() { return optional("WHATSAPP_API_TOKEN"); },
  get whatsappPhoneNumberId() { return optional("WHATSAPP_PHONE_NUMBER_ID"); },
  get billingProvider() { return env("BILLING_PROVIDER", "mock"); },
  get platformAdminEmail() { return optional("PLATFORM_ADMIN_EMAIL"); },
};
