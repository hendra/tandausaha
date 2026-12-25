import { describe, expect, it } from "vitest";
import { calculateInvoiceTotals, formatIDR, parseIDRInput } from "../src/money.js";

describe("money", () => {
  it("formats IDR", () => {
    expect(formatIDR(0)).toBe("Rp0");
    expect(formatIDR(15000)).toBe("Rp15.000");
    expect(formatIDR(1250000)).toBe("Rp1.250.000");
    expect(formatIDR(-500)).toBe("-Rp500");
  });

  it("parses IDR input", () => {
    expect(parseIDRInput("Rp1.250.000")).toBe(1250000);
    expect(parseIDRInput("12.000")).toBe(12000);
    expect(parseIDRInput("")).toBe(0);
  });

  it("calculates totals deterministically", () => {
    const totals = calculateInvoiceTotals(
      [
        { description: "A", quantity: 2, unitPriceMinor: 50000 },
        { description: "B", quantity: 1, unitPriceMinor: 25000 },
      ],
      10000,
      11,
    );
    expect(totals.subtotalMinor).toBe(125000);
    expect(totals.discountMinor).toBe(10000);
    expect(totals.taxableBaseMinor).toBe(115000);
    expect(totals.taxMinor).toBe(12650); // 11% of 115000
    expect(totals.totalMinor).toBe(127650);
  });

  it("clamps discount and tax", () => {
    const totals = calculateInvoiceTotals(
      [{ description: "A", quantity: 1, unitPriceMinor: 10000 }],
      99999,
      200,
    );
    expect(totals.discountMinor).toBe(10000);
    expect(totals.taxMinor).toBe(0);
    expect(totals.totalMinor).toBe(0);
  });
});
