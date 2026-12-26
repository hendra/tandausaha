import { z } from "zod";
import { WORKSPACE_ROLES, PLAN_IDS } from "./constants.js";
import { INDONESIAN_PHONE_REGEX, normalizeLocalPhone } from "./phone.js";

export const localPhoneSchema = z
  .string()
  .trim()
  .max(30)
  .transform((v) => (v ? normalizeLocalPhone(v) : ""))
  .refine(
    (v) => v === "" || INDONESIAN_PHONE_REGEX.test(v),
    "Nomor telepon harus format lokal Indonesia (contoh: 08123456789).",
  )
  .optional()
  .default("");

export const emailSchema = z.string().trim().toLowerCase().email("Email tidak valid.");
export const passwordSchema = z
  .string()
  .min(8, "Kata sandi minimal 8 karakter.")
  .max(72, "Kata sandi maksimal 72 karakter.");
export const nameSchema = z.string().trim().min(2, "Nama minimal 2 karakter.").max(100);
export const workspaceNameSchema = z
  .string()
  .trim()
  .min(2, "Nama workspace minimal 2 karakter.")
  .max(100);

export const registerSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  workspaceName: workspaceNameSchema.optional(),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Kata sandi wajib diisi."),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });
export const resetPasswordSchema = z.object({
  token: z.string().min(1),
  password: passwordSchema,
});

export const createWorkspaceSchema = z.object({
  name: workspaceNameSchema,
});

export const updateWorkspaceSchema = z.object({
  name: workspaceNameSchema,
});

export const updateMyProfileSchema = z.object({
  name: nameSchema,
});

export const membershipRoleSchema = z.enum(WORKSPACE_ROLES);
export const planIdSchema = z.enum(PLAN_IDS);

export const operatingTimeSlotSchema = z
  .object({
    open: z.string().regex(/^\d{2}:\d{2}$/, "Format jam harus HH:MM"),
    close: z.string().regex(/^\d{2}:\d{2}$/, "Format jam harus HH:MM"),
  })
  .refine((s) => s.open !== s.close, "Jam buka dan tutup tidak boleh sama.");

export const operatingDayScheduleSchema = z.object({
  isOpen: z.boolean(),
  slots: z.array(operatingTimeSlotSchema).max(6),
});

export const openingHoursScheduleSchema = z
  .object({
    mon: operatingDayScheduleSchema,
    tue: operatingDayScheduleSchema,
    wed: operatingDayScheduleSchema,
    thu: operatingDayScheduleSchema,
    fri: operatingDayScheduleSchema,
    sat: operatingDayScheduleSchema,
    sun: operatingDayScheduleSchema,
  })
  .nullable()
  .optional();

export const businessProfileSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(3).max(63),
  tagline: z.string().trim().max(160).optional().default(""),
  description: z.string().trim().max(2000).optional().default(""),
  category: z.string().trim().max(80).optional().default(""),
  location: z.string().trim().max(160).optional().default(""),
  province: z.string().trim().max(100).optional().default(""),
  regency: z.string().trim().max(100).optional().default(""),
  district: z.string().trim().max(100).optional().default(""),
  village: z.string().trim().max(100).optional().default(""),
  googleMapsUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => !v || /^https?:\/\//i.test(v), "Link Google Maps harus diawali http:// atau https://")
    .optional()
    .default(""),
  openingHours: z.string().trim().max(600).optional().default(""),
  openingHoursSchedule: openingHoursScheduleSchema,
  whatsapp: localPhoneSchema,
  phone: localPhoneSchema,
  email: z.string().trim().email().optional().or(z.literal("")).default(""),
  website: z
    .string()
    .trim()
    .url()
    .refine((v) => /^https?:\/\//i.test(v), "URL harus diawali http:// atau https://")
    .optional()
    .or(z.literal(""))
    .default(""),
  instagram: z.string().trim().max(100).optional().default(""),
  facebook: z.string().trim().max(100).optional().default(""),
  tiktok: z.string().trim().max(100).optional().default(""),
  linkedin: z.string().trim().max(150).optional().default(""),
  threads: z.string().trim().max(100).optional().default(""),
  address: z.string().trim().max(300).optional().default(""),
  isPublished: z.boolean().optional().default(false),
});

export const catalogItemSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().default(""),
  priceMinor: z.number().int().min(0).max(2_000_000_000).nullable().optional().default(null),
  isActive: z.boolean().optional().default(true),
});

export const customerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().optional().or(z.literal("")).default(""),
  phone: localPhoneSchema,
  address: z.string().trim().max(400).optional().default(""),
  notes: z.string().trim().max(1000).optional().default(""),
});

export const invoiceLineSchema = z.object({
  description: z.string().trim().min(1).max(300),
  quantity: z.number().int().min(1).max(100000),
  unitPriceMinor: z.number().int().min(0).max(2_000_000_000),
});

export const invoiceSchema = z.object({
  customerId: z.string().uuid().nullable().optional(),
  customerName: z.string().trim().min(2).max(120),
  customerEmail: z.string().trim().email().optional().or(z.literal("")).default(""),
  customerAddress: z.string().trim().max(400).optional().default(""),
  issueDate: z.string().min(1),
  dueDate: z.string().min(1),
  currency: z.literal("IDR").default("IDR"),
  discountMinor: z.number().int().min(0).max(2_000_000_000).default(0),
  taxPercent: z.number().min(0).max(100).default(0),
  notes: z.string().trim().max(2000).optional().default(""),
  lines: z.array(invoiceLineSchema).min(1).max(100),
});

export const paymentSchema = z.object({
  amountMinor: z.number().int().min(1).max(2_000_000_000),
  paidAt: z.string().min(1),
  method: z.string().trim().min(1).max(60).default("transfer"),
  note: z.string().trim().max(500).optional().default(""),
});

export const verificationRequestSchema = z.object({
  businessLegalName: z.string().trim().min(2).max(160),
  businessType: z.string().trim().min(2).max(80),
  nib: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d{13}$/.test(v), "NIB harus terdiri dari 13 digit angka.")
    .optional()
    .default(""),
  contactName: z.string().trim().min(2).max(120),
  contactEmail: emailSchema,
  contactPhone: z.string().trim().min(6).max(30),
  address: z.string().trim().min(5).max(400),
  websiteOrSocial: z.string().trim().max(200).optional().default(""),
  linkedin: z.string().trim().max(150).optional().default(""),
  notes: z.string().trim().max(2000).optional().default(""),
  declarationAccepted: z.literal(true, {
    errorMap: () => ({ message: "Anda harus menyetujui pernyataan keaslian data." }),
  }),
});

export const reportSchema = z.object({
  reason: z.string().trim().min(10).max(2000),
  reportType: z.enum(["inaccuracy", "correction", "removal", "other"]).optional().default("inaccuracy"),
  requestedChange: z.string().trim().max(2000).optional().default(""),
  reporterName: z.string().trim().max(120).optional().default(""),
  reporterEmail: z.string().trim().email().optional().or(z.literal("")).default(""),
  reporterPhone: z.string().trim().max(30).optional().default(""),
});

export const claimRequestSchema = z.object({
  requesterName: z.string().trim().min(2, "Nama pemohon minimal 2 karakter.").max(120),
  requesterRole: z.string().trim().min(2, "Peran dalam usaha wajib diisi.").max(120),
  requesterEmail: emailSchema.optional().or(z.literal("")).default(""),
  requesterPhone: localPhoneSchema,
  proofMethod: z.enum(["official_website_admin", "business_email_domain", "manual_review"]).default("manual_review"),
  proofNote: z.string().trim().min(10, "Jelaskan hubungan Anda dengan usaha (minimal 10 karakter).").max(2000),
  websiteAdminProof: z.string().trim().max(2000).optional().default(""),
  declarationAccepted: z.literal(true, {
    errorMap: () => ({ message: "Anda harus menyatakan bahwa Anda berwenang mewakili usaha ini." }),
  }),
});

export const adminClaimReviewSchema = z.object({
  action: z.enum(["approve", "reject"]),
  note: z.string().trim().max(1000).optional().default(""),
});
