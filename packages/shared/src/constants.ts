export const APP_NAME = "TandaUsaha";
export const APP_DOMAIN = "tandausaha.id";
export const APP_TAGLINE = "Identitas digital untuk usaha Anda.";

export const WORKSPACE_ROLES = ["owner", "admin", "member"] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

export const PLAN_IDS = ["free", "starter", "growth"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export const PLAN_DEFINITIONS: Record<
  PlanId,
  {
    id: PlanId;
    name: string;
    priceIdrMonthly: number | null; // null = gratis; angka adalah contoh placeholder
    description: string;
    limits: {
      maxMembers: number;
      maxCatalogItems: number;
      maxInvoicesPerMonth: number;
      maxWhatsappMessagesPerMonth: number;
      customSlug: boolean;
      verificationRequest: boolean;
      invoicePdf: boolean;
      removeBranding: boolean;
    };
  }
> = {
  free: {
    id: "free",
    name: "Gratis",
    priceIdrMonthly: 0,
    description: "Mulai tampil online dan kirim invoice dasar.",
    limits: {
      maxMembers: 2,
      maxCatalogItems: 10,
      maxInvoicesPerMonth: 10,
      maxWhatsappMessagesPerMonth: 50,
      customSlug: true,
      verificationRequest: true,
      invoicePdf: true,
      removeBranding: false,
    },
  },
  starter: {
    id: "starter",
    name: "Starter (contoh)",
    priceIdrMonthly: 99000,
    description: "Untuk usaha yang mulai aktif melayani pelanggan.",
    limits: {
      maxMembers: 5,
      maxCatalogItems: 50,
      maxInvoicesPerMonth: 100,
      maxWhatsappMessagesPerMonth: 500,
      customSlug: true,
      verificationRequest: true,
      invoicePdf: true,
      removeBranding: true,
    },
  },
  growth: {
    id: "growth",
    name: "Growth (contoh)",
    priceIdrMonthly: 249000,
    description: "Untuk tim yang butuh kapasitas lebih besar.",
    limits: {
      maxMembers: 20,
      maxCatalogItems: 500,
      maxInvoicesPerMonth: 1000,
      maxWhatsappMessagesPerMonth: 5000,
      customSlug: true,
      verificationRequest: true,
      invoicePdf: true,
      removeBranding: true,
    },
  },
};

export const INVOICE_STATUSES = [
  "draft",
  "issued",
  "partially_paid",
  "paid",
  "overdue",
  "void",
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const VERIFICATION_STATUSES = [
  "draft",
  "pending",
  "approved",
  "rejected",
  "revoked",
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const BUSINESS_REPORT_STATUSES = ["open", "reviewing", "resolved", "dismissed"] as const;
export type BusinessReportStatus = (typeof BUSINESS_REPORT_STATUSES)[number];

export const RESERVED_SLUGS = new Set([
  "admin",
  "api",
  "app",
  "dashboard",
  "login",
  "register",
  "masuk",
  "daftar",
  "keluar",
  "logout",
  "harga",
  "pricing",
  "tentang",
  "about",
  "bantuan",
  "help",
  "support",
  "kontak",
  "contact",
  "privasi",
  "privacy",
  "syarat",
  "terms",
  "kebijakan",
  "direktori",
  "directory",
  "cari",
  "search",
  "invoice",
  "invoices",
  "verifikasi",
  "verify",
  "billing",
  "settings",
  "profil",
  "profile",
  "uploads",
  "assets",
  "static",
  "sitemap.xml",
  "robots.txt",
  "health",
  "ready",
  "tandausaha",
  "www",
]);
