export const INDONESIAN_PHONE_REGEX = /^0\d{7,14}$/;

/**
 * Normalizes an Indonesian phone/WhatsApp number to local `081xxx` / `021xxx` format.
 * Converts leading `62` / `+62` or bare `8...` to `0...`.
 */
export function normalizeLocalPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("62")) return `0${digits.slice(2)}`;
  if (digits.startsWith("8")) return `0${digits}`;
  return digits;
}

/**
 * Converts a local or international Indonesian phone number to `628xxx` digits for `wa.me` links.
 */
export function toWhatsAppDigits(value: string): string {
  const local = normalizeLocalPhone(value);
  if (!local) return "";
  return local.startsWith("0") ? `62${local.slice(1)}` : local;
}
