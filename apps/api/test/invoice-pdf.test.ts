import { describe, expect, it } from "vitest";
import { renderInvoicePdf } from "../src/lib/invoice-pdf.js";

describe("renderInvoicePdf", () => {
  it("renders a valid PDF document with Ink Indigo layout", async () => {
    const bytes = await renderInvoicePdf({
      business: {
        name: "Kopi Nusantara",
        address: "Jl. Contoh No. 12, Bandung",
        email: "halo@kopinusantara.id",
        phone: "0221234567",
      },
      invoice: {
        invoiceNumber: "INV-2026-014",
        status: "paid",
        issueDate: "2026-12-25",
        dueDate: "2026-12-31",
        customerName: "Warung Sederhana",
        customerEmail: "owner@warungsederhana.id",
        customerAddress: "Jl. Merdeka No. 45, Jakarta Pusat",
        subtotalMinor: 205000,
        discountMinor: 5000,
        taxPercent: 11,
        taxMinor: 22000,
        totalMinor: 222000,
        amountPaidMinor: 222000,
        notes: "Terima kasih telah berbelanja di Kopi Nusantara.",
        lines: [
          {
            description: "Kopi susu 1 liter",
            quantity: 1,
            unitPriceMinor: 85000,
            lineTotalMinor: 85000,
          },
          {
            description: "Biji kopi arabika 200 g (roasting medium)",
            quantity: 1,
            unitPriceMinor: 120000,
            lineTotalMinor: 120000,
          },
        ],
      },
    });

    expect(bytes.byteLength).toBeGreaterThan(1000);
    const header = new TextDecoder().decode(bytes.slice(0, 5));
    expect(header).toBe("%PDF-");
  });
});
