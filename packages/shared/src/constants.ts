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
      maxWorkspaces: number;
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
      maxWorkspaces: 999999,
      maxMembers: 999999,
      maxCatalogItems: 999999,
      maxInvoicesPerMonth: 999999,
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
      maxWorkspaces: 5,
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
      maxWorkspaces: 10,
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

export const BUSINESS_ENTITY_TYPES = [
  "Perseorangan",
  "UMKM",
  "CV (Commanditaire Vennootschap)",
  "PT (Perseroan Terbatas)",
  "PT Perorangan",
  "Firma",
  "Koperasi",
  "Yayasan",
  "UD (Usaha Dagang)",
  "Lainnya",
] as const;
export type BusinessEntityType = (typeof BUSINESS_ENTITY_TYPES)[number];

export const BUSINESS_CATEGORIES = [
  "Kuliner & F&B",
  "Retail & Toko",
  "Fashion & Aksesoris",
  "Kesehatan & Kecantikan",
  "Jasa & Konsultasi",
  "Teknologi & Digital",
  "Kreatif, Desain & Media",
  "Pendidikan & Pelatihan",
  "Properti & Konstruksi",
  "Otomotif & Bengkel",
  "Pertanian, Peternakan & Perikanan",
  "Kerajinan & Manufaktur",
  "Travel, Akomodasi & Pariwisata",
  "Logistik & Transportasi",
  "Event & Hiburan",
  "Lainnya",
] as const;

export const OPERATING_DAYS = [
  { key: "mon", label: "Senin", short: "Sen" },
  { key: "tue", label: "Selasa", short: "Sel" },
  { key: "wed", label: "Rabu", short: "Rab" },
  { key: "thu", label: "Kamis", short: "Kam" },
  { key: "fri", label: "Jumat", short: "Jum" },
  { key: "sat", label: "Sabtu", short: "Sab" },
  { key: "sun", label: "Minggu", short: "Min" },
] as const;

export type OperatingDayKey = (typeof OPERATING_DAYS)[number]["key"];

export type OperatingTimeSlot = {
  open: string;
  close: string;
};

export type OperatingDaySchedule = {
  isOpen: boolean;
  slots: OperatingTimeSlot[];
};

export type OpeningHoursSchedule = Record<OperatingDayKey, OperatingDaySchedule>;

export const OPERATING_TIME_OPTIONS: string[] = Array.from({ length: 48 }, (_, idx) => {
  const h = String(Math.floor(idx / 2)).padStart(2, "0");
  const m = idx % 2 === 0 ? "00" : "30";
  return `${h}:${m}`;
}).concat(["23:59"]);

export function createDefaultOpeningHoursSchedule(): OpeningHoursSchedule {
  return {
    mon: { isOpen: true, slots: [{ open: "08:00", close: "17:00" }] },
    tue: { isOpen: true, slots: [{ open: "08:00", close: "17:00" }] },
    wed: { isOpen: true, slots: [{ open: "08:00", close: "17:00" }] },
    thu: { isOpen: true, slots: [{ open: "08:00", close: "17:00" }] },
    fri: { isOpen: true, slots: [{ open: "08:00", close: "17:00" }] },
    sat: { isOpen: false, slots: [{ open: "09:00", close: "15:00" }] },
    sun: { isOpen: false, slots: [{ open: "09:00", close: "15:00" }] },
  };
}

export function formatOpeningHoursSchedule(schedule: Partial<OpeningHoursSchedule> | null | undefined): string {
  if (!schedule) return "";
  const openDays: { label: string; text: string }[] = [];
  for (const day of OPERATING_DAYS) {
    const entry = schedule[day.key];
    if (!entry?.isOpen || !entry.slots?.length) continue;
    const slotText = entry.slots.map((s) => `${s.open}–${s.close}`).join(", ");
    openDays.push({ label: day.label, text: slotText });
  }
  if (openDays.length === 0) return "Tutup sementara";
  return openDays.map((d) => `${d.label} ${d.text}`).join("; ");
}

export type BusinessAddressParts = {
  address?: string | null;
  village?: string | null;
  district?: string | null;
  regency?: string | null;
  province?: string | null;
  googleMapsUrl?: string | null;
};

function extractMapsQueryFromUrl(urlStr: string | null | undefined): string {
  if (!urlStr || !/^https?:\/\//i.test(urlStr.trim())) return "";
  try {
    const u = new URL(urlStr.trim());
    const q = u.searchParams.get("q") || u.searchParams.get("query");
    if (q && q.trim()) return q.trim();
    const atMatch = u.pathname.match(/@(-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?)/);
    if (atMatch?.[1]) return atMatch[1];
  } catch {
    // ignore malformed URL
  }
  return "";
}

export function buildGoogleMapsLink(parts: BusinessAddressParts): string | null {
  const raw = parts.googleMapsUrl?.trim();
  if (raw && /^https?:\/\//i.test(raw)) return raw;
  const query = [parts.address, parts.village, parts.district, parts.regency, parts.province]
    .map((v) => v?.trim())
    .filter(Boolean)
    .join(", ");
  return query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : null;
}

export function buildGoogleMapsEmbedUrl(parts: BusinessAddressParts): string | null {
  const addressQuery = [parts.address, parts.village, parts.district, parts.regency, parts.province]
    .map((v) => v?.trim())
    .filter(Boolean)
    .join(", ");
  const query = addressQuery || extractMapsQueryFromUrl(parts.googleMapsUrl);
  return query
    ? `https://maps.google.com/maps?q=${encodeURIComponent(query)}&t=&z=15&ie=UTF8&iwloc=&output=embed`
    : null;
}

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
  "kebijakan-privasi",
  "syarat",
  "terms",
  "syarat-dan-ketentuan",
  "kebijakan",
  "blog",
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
