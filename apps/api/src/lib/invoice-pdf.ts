import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatIDR } from "@tandausaha/shared";

type InvoiceLine = {
  description: string;
  quantity: number;
  unitPriceMinor: number;
  lineTotalMinor: number;
};

type InvoicePdfInput = {
  invoice: {
    invoiceNumber?: string | null;
    status: string;
    issueDate: string | Date;
    dueDate: string | Date;
    customerName: string;
    customerEmail?: string | null;
    customerAddress?: string | null;
    subtotalMinor: number;
    discountMinor: number;
    taxPercent: number;
    taxMinor: number;
    totalMinor: number;
    amountPaidMinor: number;
    notes?: string | null;
    lines: InvoiceLine[];
  };
  business: {
    name?: string | null;
    address?: string | null;
    email?: string | null;
    phone?: string | null;
  };
};

// Ink Indigo palette mapped to 0..1 RGB
const C = {
  ink: rgb(23 / 255, 23 / 255, 46 / 255),
  muted: rgb(91 / 255, 94 / 255, 115 / 255),
  indigo: rgb(79 / 255, 70 / 255, 229 / 255),
  navy: rgb(20 / 255, 19 / 255, 46 / 255),
  amber: rgb(245 / 255, 166 / 255, 35 / 255),
  tint: rgb(238 / 255, 240 / 255, 255 / 255),
  bg: rgb(247 / 255, 247 / 255, 252 / 255),
  line: rgb(227 / 255, 229 / 255, 245 / 255),
  white: rgb(1, 1, 1),
  greenBg: rgb(236 / 255, 253 / 255, 243 / 255),
  greenText: rgb(22 / 255, 101 / 255, 52 / 255),
  warnBg: rgb(1, 244 / 255, 214 / 255),
  warnText: rgb(138 / 255, 90 / 255, 0),
  redBg: rgb(253 / 255, 236 / 255, 236 / 255),
  redText: rgb(184 / 255, 61 / 255, 61 / 255),
};

function safeText(v: unknown): string {
  // Standard Helvetica in pdf-lib supports WinAnsi; replace unsupported chars gracefully
  return String(v ?? "").replace(/[^\x20-\x7E\xA0-\xFF]/g, " ");
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const clean = safeText(text).replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      // Break overly long single tokens
      if (font.widthOfTextAtSize(word, size) > maxWidth) {
        let chunk = "";
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, size) <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk) lines.push(chunk);
            chunk = ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function statusStyle(status: string) {
  const s = status.toLowerCase();
  if (s === "paid") return { label: "LUNAS", bg: C.greenBg, fg: C.greenText };
  if (s === "partially_paid" || s === "partial") return { label: "SEBAGIAN", bg: C.warnBg, fg: C.warnText };
  if (s === "issued") return { label: "TERBIT", bg: C.tint, fg: C.indigo };
  if (s === "sent") return { label: "TERKIRIM", bg: C.tint, fg: C.indigo };
  if (s === "overdue") return { label: "JATUH TEMPO", bg: C.redBg, fg: C.redText };
  if (s === "void") return { label: "VOID", bg: C.redBg, fg: C.redText };
  return { label: s.toUpperCase() || "DRAFT", bg: C.bg, fg: C.muted };
}

export async function renderInvoicePdf({ invoice, business }: InvoicePdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const M = 44; // margin
  const CONTENT_W = PAGE_W - M * 2;

  let page = pdf.addPage([PAGE_W, PAGE_H]);

  const drawText = (
    p: PDFPage,
    text: string,
    x: number,
    y: number,
    size = 10,
    f = font,
    color = C.ink,
  ) => {
    p.drawText(safeText(text), { x, y, size, font: f, color });
  };

  const drawRight = (
    p: PDFPage,
    text: string,
    rightX: number,
    y: number,
    size = 10,
    f = font,
    color = C.ink,
  ) => {
    const s = safeText(text);
    const w = f.widthOfTextAtSize(s, size);
    p.drawText(s, { x: rightX - w, y, size, font: f, color });
  };

  const drawFooter = (p: PDFPage) => {
    p.drawLine({
      start: { x: M, y: 50 },
      end: { x: PAGE_W - M, y: 50 },
      thickness: 0.75,
      color: C.line,
    });
    drawText(
      p,
      "Dokumen ini dibuat oleh TandaUsaha. Ini bukan faktur pajak dan bukan tanda tangan elektronik.",
      M,
      36,
      8,
      font,
      C.muted,
    );
    drawRight(p, "tandausaha.id", PAGE_W - M, 36, 8, bold, C.indigo);
  };

  const drawTopBar = (p: PDFPage) => {
    p.drawRectangle({ x: 0, y: PAGE_H - 6, width: PAGE_W - 140, height: 6, color: C.indigo });
    p.drawRectangle({ x: PAGE_W - 140, y: PAGE_H - 6, width: 140, height: 6, color: C.amber });
  };

  // Top accent bar (Indigo + Amber)
  drawTopBar(page);

  // Header: Business identity (left) + Invoice meta (right)
  const bizName = safeText(business.name || "TandaUsaha");
  const initial = (bizName.trim()[0] || "T").toUpperCase();

  // Brand square mark
  page.drawRectangle({ x: M, y: PAGE_H - 72, width: 34, height: 34, color: C.indigo });
  page.drawRectangle({ x: M + 26, y: PAGE_H - 68, width: 4, height: 4, color: C.amber });
  const initW = bold.widthOfTextAtSize(initial, 16);
  drawText(page, initial, M + (34 - initW) / 2, PAGE_H - 60, 16, bold, C.white);

  drawText(page, bizName, M + 44, PAGE_H - 53, 16, bold, C.ink);
  const contactLine = [business.email, business.phone].filter(Boolean).join("  |  ");
  let headerLeftY = PAGE_H - 68;
  if (contactLine) {
    drawText(page, contactLine, M + 44, headerLeftY, 8.5, font, C.muted);
    headerLeftY -= 12;
  }
  const addrLines = wrapText(business.address || "", font, 8.5, 270).slice(0, 2);
  for (const al of addrLines) {
    drawText(page, al, M + 44, headerLeftY, 8.5, font, C.muted);
    headerLeftY -= 11;
  }

  // Right side: INVOICE title, number, status badge
  drawRight(page, "INVOICE", PAGE_W - M, PAGE_H - 54, 22, bold, C.indigo);
  drawRight(
    page,
    invoice.invoiceNumber ? `#${invoice.invoiceNumber}` : "#(Draft)",
    PAGE_W - M,
    PAGE_H - 72,
    10.5,
    bold,
    C.ink,
  );
  const st = statusStyle(invoice.status);
  const badgeW = bold.widthOfTextAtSize(st.label, 8) + 18;
  const badgeX = PAGE_W - M - badgeW;
  const badgeY = PAGE_H - 96;
  page.drawRectangle({ x: badgeX, y: badgeY, width: badgeW, height: 17, color: st.bg });
  drawText(page, st.label, badgeX + 9, badgeY + 5.5, 8, bold, st.fg);

  // Bill-to + Dates card
  const cardTop = Math.min(headerLeftY, badgeY) - 18;
  const custAddrLines = wrapText(invoice.customerAddress || "", font, 9, 250).slice(0, 3);
  const cardH = Math.max(84, 54 + custAddrLines.length * 12);
  const cardY = cardTop - cardH;

  page.drawRectangle({
    x: M,
    y: cardY,
    width: CONTENT_W,
    height: cardH,
    color: C.bg,
    borderColor: C.line,
    borderWidth: 1,
  });

  // Left: Bill To
  let ly = cardTop - 18;
  drawText(page, "TAGIHAN KEPADA", M + 16, ly, 8, bold, C.indigo);
  ly -= 16;
  drawText(page, invoice.customerName, M + 16, ly, 11, bold, C.ink);
  ly -= 13;
  if (invoice.customerEmail) {
    drawText(page, invoice.customerEmail, M + 16, ly, 9, font, C.muted);
    ly -= 12;
  }
  for (const cal of custAddrLines) {
    drawText(page, cal, M + 16, ly, 9, font, C.muted);
    ly -= 12;
  }

  // Right: Dates
  let ry = cardTop - 18;
  const metaLabelX = PAGE_W - M - 175;
  const metaValX = PAGE_W - M - 16;
  drawText(page, "DETAIL INVOICE", metaLabelX, ry, 8, bold, C.indigo);
  ry -= 17;
  drawText(page, "Tanggal terbit", metaLabelX, ry, 9, font, C.muted);
  drawRight(page, String(invoice.issueDate).slice(0, 10), metaValX, ry, 9, bold, C.ink);
  ry -= 15;
  drawText(page, "Jatuh tempo", metaLabelX, ry, 9, font, C.muted);
  drawRight(page, String(invoice.dueDate).slice(0, 10), metaValX, ry, 9, bold, C.ink);
  ry -= 15;
  drawText(page, "Mata uang", metaLabelX, ry, 9, font, C.muted);
  drawRight(page, "IDR", metaValX, ry, 9, bold, C.ink);

  // Table header helper
  const drawTableHeader = (p: PDFPage, topY: number) => {
    p.drawRectangle({ x: M, y: topY - 24, width: CONTENT_W, height: 24, color: C.navy });
    drawText(p, "DESKRIPSI", M + 12, topY - 15.5, 8, bold, C.white);
    drawRight(p, "QTY", M + 315, topY - 15.5, 8, bold, C.white);
    drawRight(p, "HARGA", M + 415, topY - 15.5, 8, bold, C.white);
    drawRight(p, "JUMLAH", PAGE_W - M - 12, topY - 15.5, 8, bold, C.white);
    return topY - 24;
  };

  let y = drawTableHeader(page, cardY - 20);

  // Line items
  invoice.lines.forEach((line, idx) => {
    const descLines = wrapText(line.description, font, 9.5, 250);
    const rowH = Math.max(24, descLines.length * 13 + 10);

    if (y - rowH < 150) {
      drawFooter(page);
      page = pdf.addPage([PAGE_W, PAGE_H]);
      drawTopBar(page);
      y = drawTableHeader(page, PAGE_H - 40);
    }

    if (idx % 2 === 1) {
      page.drawRectangle({ x: M, y: y - rowH, width: CONTENT_W, height: rowH, color: C.bg });
    }
    page.drawLine({
      start: { x: M, y: y - rowH },
      end: { x: PAGE_W - M, y: y - rowH },
      thickness: 0.5,
      color: C.line,
    });

    let dy = y - 15;
    for (const dl of descLines) {
      drawText(page, dl, M + 12, dy, 9.5, font, C.ink);
      dy -= 13;
    }
    drawRight(page, String(line.quantity), M + 315, y - 15, 9.5, font, C.ink);
    drawRight(page, formatIDR(line.unitPriceMinor), M + 415, y - 15, 9.5, font, C.muted);
    drawRight(page, formatIDR(line.lineTotalMinor), PAGE_W - M - 12, y - 15, 9.5, bold, C.ink);

    y -= rowH;
  });

  // Totals block (ensure enough room on current page)
  if (y < 210) {
    drawFooter(page);
    page = pdf.addPage([PAGE_W, PAGE_H]);
    drawTopBar(page);
    y = PAGE_H - 50;
  }

  y -= 18;
  const sumX = PAGE_W - M - 220;
  const sumRight = PAGE_W - M - 12;

  const drawSumRow = (label: string, value: string, isBold = false, color = C.ink) => {
    drawText(page, label, sumX + 12, y, 9.5, isBold ? bold : font, C.muted);
    drawRight(page, value, sumRight, y, 9.5, isBold ? bold : font, color);
    y -= 16;
  };

  drawSumRow("Subtotal", formatIDR(invoice.subtotalMinor));
  drawSumRow("Diskon", `-${formatIDR(invoice.discountMinor)}`);
  drawSumRow(`Pajak (${invoice.taxPercent}%)`, formatIDR(invoice.taxMinor));

  // Total highlight bar
  y -= 4;
  page.drawRectangle({ x: sumX, y: y - 8, width: 220, height: 26, color: C.indigo });
  drawText(page, "TOTAL", sumX + 12, y + 1, 10, bold, C.white);
  drawRight(page, formatIDR(invoice.totalMinor), sumRight, y + 1, 11, bold, C.white);
  y -= 24;

  const balance = Math.max(0, invoice.totalMinor - invoice.amountPaidMinor);
  drawSumRow("Dibayar", formatIDR(invoice.amountPaidMinor));
  drawSumRow("Sisa tagihan", formatIDR(balance), true, balance > 0 ? C.indigo : C.greenText);

  // Notes
  if (invoice.notes && y > 95) {
    const noteLines = wrapText(invoice.notes, font, 9, CONTENT_W - 28).slice(0, 4);
    if (noteLines.length > 0) {
      const noteTop = y - 10;
      const noteH = 26 + noteLines.length * 12;
      if (noteTop - noteH > 62) {
        page.drawRectangle({ x: M, y: noteTop - noteH, width: 3, height: noteH, color: C.amber });
        page.drawRectangle({ x: M + 3, y: noteTop - noteH, width: CONTENT_W - 3, height: noteH, color: C.bg });
        drawText(page, "CATATAN", M + 14, noteTop - 15, 8, bold, C.indigo);
        let ny = noteTop - 29;
        for (const nl of noteLines) {
          drawText(page, nl, M + 14, ny, 9, font, C.muted);
          ny -= 12;
        }
      }
    }
  }

  drawFooter(page);
  return pdf.save();
}
