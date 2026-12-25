const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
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

/**
 * Optimizes an uploaded image in the browser (strips metadata, optionally caps
 * dimensions, and encodes to lossless WebP/PNG when smaller than the original).
 */
export async function optimizeImageFile(file: File, maxDimension = 1600): Promise<File> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error("Format gambar harus JPG, PNG, atau WEBP.");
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
    const scale = Math.min(1, maxDimension / Math.max(width, height, 1));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      if (file.size > MAX_BYTES) throw new Error("Ukuran berkas melebihi batas 5MB.");
      return file;
    }
    ctx.drawImage(source, 0, 0, targetW, targetH);

    // Lossless WebP (quality 1.0) strips EXIF/metadata and typically beats PNG/JPEG size.
    const webpBlob = await canvasToBlob(canvas, "image/webp", 1.0);
    const pngBlob = file.type === "image/png" ? await canvasToBlob(canvas, "image/png") : null;

    let bestBlob = webpBlob;
    let ext = "webp";
    if (pngBlob && (!bestBlob || pngBlob.size < bestBlob.size)) {
      bestBlob = pngBlob;
      ext = "png";
    }

    const resized = scale < 1;
    const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
    const candidate =
      bestBlob && (bestBlob.size < file.size || resized)
        ? new File([bestBlob], `${baseName}.${ext}`, { type: bestBlob.type })
        : file;

    if (candidate.size > MAX_BYTES) {
      throw new Error("Ukuran gambar setelah optimasi masih melebihi batas 5MB.");
    }
    return candidate;
  } finally {
    cleanup?.();
  }
}
