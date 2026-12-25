const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_BYTES = 5 * 1024 * 1024;

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Berkas gambar tidak dapat dibaca."));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), type, quality));
}

function extForType(type: string): string {
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  if (type === "image/gif") return "gif";
  return "jpg";
}

async function encodeLossless(
  source: CanvasImageSource,
  width: number,
  height: number,
): Promise<{ blob: Blob; type: string } | null> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, width, height);

  // Pixel-lossless formats only. Canvas JPEG quality values are not true lossless.
  const candidates: Array<{ blob: Blob | null; type: string }> = [
    { blob: await canvasToBlob(canvas, "image/png"), type: "image/png" },
    { blob: await canvasToBlob(canvas, "image/webp", 1.0), type: "image/webp" },
  ];

  let best: { blob: Blob; type: string } | null = null;
  for (const candidate of candidates) {
    if (!candidate.blob) continue;
    if (!best || candidate.blob.size < best.blob.size) {
      best = { blob: candidate.blob, type: candidate.type };
    }
  }
  return best;
}

/**
 * Optimizes an uploaded image in the browser before upload.
 * - Strips metadata by re-encoding JPG/PNG/WEBP through canvas.
 * - Preserves original dimensions unless the result exceeds MAX_BYTES.
 * - Prefers pixel-lossless output (PNG/WebP) and keeps GIFs untouched to preserve animation.
 */
export async function optimizeImageFile(file: File, maxDimension = 4096): Promise<File> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error("Format gambar harus JPG, PNG, WEBP, atau GIF.");
  }

  // GIF can be animated; canvas re-encode would drop frames. Keep original bytes.
  if (file.type === "image/gif") {
    if (file.size > MAX_BYTES) throw new Error("Ukuran gambar melebihi batas 5MB.");
    return file;
  }

  let width = 0;
  let height = 0;
  let source: CanvasImageSource;
  let cleanup: (() => void) | undefined;

  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    width = bitmap.width;
    height = bitmap.height;
    source = bitmap;
    cleanup = () => bitmap.close();
  } else {
    const img = await loadImageElement(file);
    width = img.naturalWidth;
    height = img.naturalHeight;
    source = img;
  }

  try {
    // First pass: preserve dimensions (lossless pixels, strips metadata).
    let best = await encodeLossless(source, width, height);

    // Fallback only when needed for size limit: scale down progressively.
    const maxSide = Math.max(width, height);
    if ((!best || best.blob.size > MAX_BYTES) && maxSide > 1) {
      let scale = maxSide > maxDimension ? maxDimension / maxSide : 0.8;
      for (let attempt = 0; attempt < 6 && scale > 0.05; attempt++) {
        const targetW = Math.max(1, Math.round(width * scale));
        const targetH = Math.max(1, Math.round(height * scale));
        const scaled = await encodeLossless(source, targetW, targetH);
        if (scaled && (!best || scaled.blob.size < best.blob.size)) best = scaled;
        if (best && best.blob.size <= MAX_BYTES) break;
        scale *= 0.8;
      }
    }

    const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
    const chosen =
      best
        ? new File([best.blob], `${baseName}.${extForType(best.type)}`, { type: best.type })
        : file;

    if (chosen.size > MAX_BYTES) {
      throw new Error("Ukuran gambar setelah optimasi masih melebihi batas 5MB.");
    }
    return chosen;
  } finally {
    cleanup?.();
  }
}
