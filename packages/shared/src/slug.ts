import { RESERVED_SLUGS } from "./constants.js";

export function normalizeSlug(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 63);
}

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug.toLowerCase());
}

export function isValidSlug(slug: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?$/.test(slug) && !isReservedSlug(slug);
}

export function validateSlug(
  input: string,
): { ok: true; slug: string } | { ok: false; reason: string } {
  const slug = normalizeSlug(input);
  if (!slug) return { ok: false, reason: "Slug tidak boleh kosong." };
  if (slug.length < 3) return { ok: false, reason: "Slug minimal 3 karakter." };
  if (isReservedSlug(slug)) return { ok: false, reason: "Slug ini tidak tersedia." };
  if (!/^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?$/.test(slug)) {
    return { ok: false, reason: "Slug hanya boleh huruf kecil, angka, dan tanda hubung." };
  }
  return { ok: true, slug };
}
