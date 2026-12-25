const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_BYTES = 1 * 1024 * 1024;

export type ImageUploadKind = "logo" | "cover" | "catalog" | "gallery";

export type ImagePreset = {
  label: string;
  maxBytes: number;
  maxDimension: number;
  minWidth: number;
  minHeight: number;
  minAspectRatio: number;
  maxAspectRatio: number;
};

export const IMAGE_PRESETS: Record<ImageUploadKind, ImagePreset> = {
  logo: {
    label: "Logo",
    maxBytes: MAX_BYTES,
    maxDimension: 512,
    minWidth: 128,
    minHeight: 128,
    minAspectRatio: 0.5,
    maxAspectRatio: 2,
  },
  cover: {
    label: "Cover",
    maxBytes: MAX_BYTES,
    maxDimension: 1600,
    minWidth: 600,
    minHeight: 200,
    minAspectRatio: 1.2,
    maxAspectRatio: 5,
  },
  catalog: {
    label: "Gambar katalog",
    maxBytes: MAX_BYTES,
    maxDimension: 1200,
    minWidth: 300,
    minHeight: 225,
    minAspectRatio: 0.5,
    maxAspectRatio: 2.5,
  },
  gallery: {
    label: "Foto galeri",
    maxBytes: MAX_BYTES,
    maxDimension: 1200,
    minWidth: 300,
    minHeight: 225,
    minAspectRatio: 0.5,
    maxAspectRatio: 2.5,
  },
};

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

async function encodeCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  lossyFallback = false,
): Promise<{ blob: Blob; type: string } | null> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, width, height);

  const candidates: Array<{ blob: Blob | null; type: string }> = [
    { blob: await canvasToBlob(canvas, "image/png"), type: "image/png" },
    { blob: await canvasToBlob(canvas, "image/webp", 1.0), type: "image/webp" },
  ];
  if (lossyFallback) {
    candidates.push(
      { blob: await canvasToBlob(canvas, "image/webp", 0.88), type: "image/webp" },
      { blob: await canvasToBlob(canvas, "image/webp", 0.78), type: "image/webp" },
      { blob: await canvasToBlob(canvas, "image/jpeg", 0.85), type: "image/jpeg" },
    );
  }

  let best: { blob: Blob; type: string } | null = null;
  for (const candidate of candidates) {
    if (!candidate.blob) continue;
    if (!best || candidate.blob.size < best.blob.size) {
      best = { blob: candidate.blob, type: candidate.type };
    }
  }
  return best;
}

function validateDimensions(width: number, height: number, preset: ImagePreset): void {
  if (width < preset.minWidth || height < preset.minHeight) {
    throw new Error(
      `${preset.label} minimal berukuran ${preset.minWidth}×${preset.minHeight} px (gambar Anda ${width}×${height} px).`,
    );
  }
  const ratio = width / height;
  if (ratio < preset.minAspectRatio || ratio > preset.maxAspectRatio) {
    if (preset.minAspectRatio >= 1.2) {
      throw new Error(
        `Rasio ${preset.label.toLowerCase()} harus lanskap agar tampil rapi (disarankan sekitar 3:1 atau 16:9).`,
      );
    }
    throw new Error(
      `Rasio ${preset.label.toLowerCase()} terlalu ekstrem agar tetap tampil rapi.`,
    );
  }
}

/**
 * Validates dimensions/size and optimizes an uploaded image in the browser before upload.
 * - Enforces preset minimum dimensions, aspect ratio, and 1MB max file size.
 * - Strips metadata by re-encoding JPG/PNG/WEBP through canvas.
 * - Prefers pixel-lossless output (PNG/WebP), falling back to high-quality WebP/JPEG or resize if needed for 1MB.
 * - Keeps GIFs untouched to preserve animation.
 */
export async function optimizeImageFile(file: File, kind: ImageUploadKind): Promise<File> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error("Format gambar harus JPG, PNG, WEBP, atau GIF.");
  }

  const preset = IMAGE_PRESETS[kind];

  let width = 0;
  let height = 0;
  let source: CanvasImageSource | null = null;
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
    validateDimensions(width, height, preset);

    // GIF can be animated; canvas re-encode would drop frames. Keep original bytes.
    if (file.type === "image/gif") {
      if (file.size > preset.maxBytes) {
        throw new Error(`Ukuran ${preset.label.toLowerCase()} maksimal 1MB.`);
      }
      return file;
    }

    const maxSide = Math.max(width, height);
    const initialScale = maxSide > preset.maxDimension ? preset.maxDimension / maxSide : 1;
    const initW = Math.max(preset.minWidth, Math.round(width * initialScale));
    const initH = Math.max(preset.minHeight, Math.round(height * initialScale));

    // First pass: lossless PNG/WebP at target dimension.
    let best = await encodeCanvas(source, initW, initH, false);

    // Second pass: if lossless exceeds 1MB, try high-quality WebP/JPEG at target dimension.
    if (!best || best.blob.size > preset.maxBytes) {
      const lossy = await encodeCanvas(source, initW, initH, true);
      if (lossy && (!best || lossy.blob.size < best.blob.size)) {
        best = lossy;
      }
    }

    // Third pass: scale down progressively if still > 1MB, without going below minimum dimensions.
    if (!best || best.blob.size > preset.maxBytes) {
      let scale = initialScale * 0.8;
      for (let attempt = 0; attempt < 5; attempt++) {
        const targetW = Math.round(width * scale);
        const targetH = Math.round(height * scale);
        if (targetW < preset.minWidth || targetH < preset.minHeight) break;
        const scaled = await encodeCanvas(source, targetW, targetH, true);
        if (scaled && (!best || scaled.blob.size < best.blob.size)) best = scaled;
        if (best && best.blob.size <= preset.maxBytes) break;
        scale *= 0.8;
      }
    }

    const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
    const chosen =
      best
        ? new File([best.blob], `${baseName}.${extForType(best.type)}`, { type: best.type })
        : file;

    if (chosen.size > preset.maxBytes) {
      throw new Error(`Ukuran ${preset.label.toLowerCase()} setelah optimasi masih melebihi batas 1MB.`);
    }
    return chosen;
  } finally {
    cleanup?.();
  }
}
