/** Money is represented as integer minor units (Rupiah, no decimals in practice). */

export function formatIDR(amountMinor: number): string {
  const value = Math.trunc(amountMinor);
  const negative = value < 0;
  const abs = Math.abs(value);
  const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${negative ? "-" : ""}Rp${formatted}`;
}

export function parseIDRInput(input: string): number {
  const cleaned = input.replace(/[^0-9-]/g, "");
  if (!cleaned || cleaned === "-") return 0;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return 0;
  return Math.trunc(n);
}

export interface InvoiceLineInput {
  description: string;
  quantity: number; // integer units
  unitPriceMinor: number; // integer rupiah
}

export interface InvoiceTotals {
  subtotalMinor: number;
  discountMinor: number;
  taxableBaseMinor: number;
  taxMinor: number;
  totalMinor: number;
}

export function calculateInvoiceTotals(
  lines: InvoiceLineInput[],
  discountMinor: number,
  taxPercent: number,
): InvoiceTotals {
  const subtotalMinor = lines.reduce((sum, line) => {
    const qty = Math.max(0, Math.trunc(line.quantity));
    const price = Math.max(0, Math.trunc(line.unitPriceMinor));
    return sum + qty * price;
  }, 0);
  const safeDiscount = Math.min(subtotalMinor, Math.max(0, Math.trunc(discountMinor)));
  const taxableBaseMinor = subtotalMinor - safeDiscount;
  const safeTaxPercent = Math.max(0, Math.min(100, Number(taxPercent) || 0));
  // Tax rounded to nearest rupiah, deterministic.
  const taxMinor = Math.round((taxableBaseMinor * safeTaxPercent) / 100);
  const totalMinor = taxableBaseMinor + taxMinor;
  return { subtotalMinor, discountMinor: safeDiscount, taxableBaseMinor, taxMinor, totalMinor };
}

export function clampMoneyMinor(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}
