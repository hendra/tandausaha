import QRCode from "qrcode";
import { getObject } from "./storage.js";

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function resolveLogoDataUri(logoKey?: string | null, logoUrl?: string | null): Promise<string | null> {
  try {
    if (logoKey) {
      const obj = await getObject(logoKey);
      if (obj && obj.body.byteLength > 0 && obj.contentType.startsWith("image/")) {
        return `data:${obj.contentType};base64,${toBase64(obj.body)}`;
      }
    }
    if (logoUrl && (logoUrl.startsWith("https://") || logoUrl.startsWith("http://"))) {
      const res = await fetch(logoUrl, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return null;
      const contentType = (res.headers.get("content-type") ?? "").split(";")[0]?.trim() ?? "";
      if (!contentType.startsWith("image/")) return null;
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.byteLength === 0 || buf.byteLength > 1024 * 1024) return null;
      return `data:${contentType};base64,${toBase64(buf)}`;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Generates a high-error-correction SVG QR code, embedding the business logo
 * in the center as a data URI when available.
 */
export async function generateProfileQrSvg(opts: {
  url: string;
  width: number;
  darkColor?: string;
  logoKey?: string | null;
  logoUrl?: string | null;
}): Promise<string> {
  const [svg, logoDataUri] = await Promise.all([
    QRCode.toString(opts.url, {
      type: "svg",
      width: opts.width,
      margin: 1,
      errorCorrectionLevel: "H",
      color: { dark: opts.darkColor ?? "#14132e", light: "#ffffff" },
    }),
    resolveLogoDataUri(opts.logoKey, opts.logoUrl),
  ]);

  if (!logoDataUri) return svg;

  const vbMatch = svg.match(/viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/);
  const vb = vbMatch ? Number(vbMatch[1]) : 41;
  const bgSize = +(vb * 0.24).toFixed(2);
  const bgPos = +((vb - bgSize) / 2).toFixed(2);
  const bgRx = +(bgSize * 0.22).toFixed(2);
  const pad = +(bgSize * 0.12).toFixed(2);
  const imgSize = +(bgSize - pad * 2).toFixed(2);
  const imgPos = +(bgPos + pad).toFixed(2);
  const imgRx = +(imgSize * 0.18).toFixed(2);
  const strokeW = +(vb * 0.008).toFixed(3);

  const overlay =
    `<defs><clipPath id="qr-logo-clip"><rect x="${imgPos}" y="${imgPos}" width="${imgSize}" height="${imgSize}" rx="${imgRx}"/></clipPath></defs>` +
    `<rect x="${bgPos}" y="${bgPos}" width="${bgSize}" height="${bgSize}" rx="${bgRx}" fill="#ffffff" stroke="#e3e5f5" stroke-width="${strokeW}"/>` +
    `<image href="${logoDataUri}" x="${imgPos}" y="${imgPos}" width="${imgSize}" height="${imgSize}" preserveAspectRatio="xMidYMid slice" clip-path="url(#qr-logo-clip)"/>`;

  return svg.replace("</svg>", `${overlay}</svg>`);
}
