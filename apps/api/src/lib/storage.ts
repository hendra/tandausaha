import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { config } from "../config.js";
import { randomToken } from "./crypto.js";

export type StoredFile = {
  key: string;
  url: string | null; // public URL for public assets; null for private objects
  mimeType: string;
  size: number;
  originalName: string;
};

export interface StorageProvider {
  putObject(args: { key: string; body: Uint8Array; contentType: string; cacheControl?: string; isPublic?: boolean }): Promise<void>;
  getObject(key: string): Promise<{ body: Uint8Array; contentType: string } | null>;
  getSignedDownloadUrl(args: { key: string; expiresInSeconds?: number }): Promise<string>;
  getPublicUrl(key: string): string | null;
  deleteObject(key: string): Promise<void>;
}

function extForMime(mime: string): string {
  const map: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "application/pdf": "pdf" };
  return map[mime] ?? "bin";
}

function sanitizeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "file";
}

export function sanitizeStorageKey(key: string): string {
  // Prevent path traversal / absolute paths / backslashes.
  if (!key || key.includes("\\") || key.includes("\0")) throw new Error("Invalid storage key");
  const normalized = key.replace(/^\/+/, "");
  const parts = normalized.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) throw new Error("Invalid storage key");
  return parts.join("/");
}

export function isAllowedImage(file: File, maxBytes = 1 * 1024 * 1024): boolean {
  return ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type) && file.size > 0 && file.size <= maxBytes;
}
export function isAllowedDocument(file: File): boolean {
  return ["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.type) && file.size > 0 && file.size <= 10 * 1024 * 1024;
}

class S3StorageProvider implements StorageProvider {
  private client: S3Client;
  private bucket: string;
  private publicBaseUrl?: string;
  constructor(opts: { endpoint?: string; region: string; bucket: string; accessKeyId: string; secretAccessKey: string; publicBaseUrl?: string; forcePathStyle?: boolean }) {
    this.client = new S3Client({
      region: opts.region,
      endpoint: opts.endpoint,
      forcePathStyle: opts.forcePathStyle ?? !!opts.endpoint,
      credentials: { accessKeyId: opts.accessKeyId, secretAccessKey: opts.secretAccessKey },
    });
    this.bucket = opts.bucket;
    this.publicBaseUrl = opts.publicBaseUrl?.replace(/\/$/, "");
  }
  async putObject(args: { key: string; body: Uint8Array; contentType: string; cacheControl?: string; isPublic?: boolean }): Promise<void> {
    const key = sanitizeStorageKey(args.key);
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: args.body, ContentType: args.contentType, CacheControl: args.cacheControl }));
    // Public/private access is controlled by bucket policy + which URL we expose. We never mint public URLs for private objects.
    void args.isPublic;
  }
  async getObject(key: string): Promise<{ body: Uint8Array; contentType: string } | null> {
    const safe = sanitizeStorageKey(key);
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: safe }));
      if (!res.Body) return null;
      const body = await res.Body.transformToByteArray();
      return { body, contentType: res.ContentType || "application/octet-stream" };
    } catch (err: any) {
      if (err?.name === "NoSuchKey" || err?.$metadata?.httpStatusCode === 404) return null;
      throw err;
    }
  }
  async getSignedDownloadUrl(args: { key: string; expiresInSeconds?: number }): Promise<string> {
    const key = sanitizeStorageKey(args.key);
    const cmd = new GetObjectCommand({ Bucket: this.bucket, Key: key });
    return await getSignedUrl(this.client, cmd, { expiresIn: args.expiresInSeconds ?? 300 });
  }
  getPublicUrl(key: string): string | null {
    const safe = sanitizeStorageKey(key);
    const encoded = safe.split("/").map(encodeURIComponent).join("/");
    const base = this.publicBaseUrl || `${config.apiBaseUrl.replace(/\/$/, "")}/api/public/media`;
    return `${base}/${encoded}`;
  }
  async deleteObject(key: string): Promise<void> {
    const safe = sanitizeStorageKey(key);
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: safe }));
  }
}

class LocalDiskStorageProvider implements StorageProvider {
  constructor(private rootDir: string, private publicBaseUrl: string) {}
  private async resolve(key: string): Promise<string> {
    const path = await import("node:path");
    const safe = sanitizeStorageKey(key);
    const root = path.resolve(this.rootDir);
    const full = path.resolve(root, safe);
    if (!full.startsWith(root + path.sep) && full !== root) throw new Error("Invalid storage key");
    return full;
  }
  async putObject(args: { key: string; body: Uint8Array; contentType: string }): Promise<void> {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const full = await this.resolve(args.key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, args.body);
    void args.contentType;
  }
  async getObject(key: string): Promise<{ body: Uint8Array; contentType: string } | null> {
    const fs = await import("node:fs/promises");
    const full = await this.resolve(key);
    try {
      const buf = await fs.readFile(full);
      const ext = full.split(".").pop()?.toLowerCase() ?? "";
      const mimeMap: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", pdf: "application/pdf" };
      return { body: new Uint8Array(buf), contentType: mimeMap[ext] ?? "application/octet-stream" };
    } catch (err: any) {
      if (err?.code === "ENOENT") return null;
      throw err;
    }
  }
  async getSignedDownloadUrl(args: { key: string; expiresInSeconds?: number }): Promise<string> {
    // Local dev only: authorized app route serves the file; this is NOT a cryptographic signed URL.
    // Kept for same observable authorized-download flow. Documented limitation.
    const safe = sanitizeStorageKey(args.key);
    void args.expiresInSeconds;
    const base = this.publicBaseUrl.replace(/\/$/, "");
    return `${base}/${safe.split("/").map(encodeURIComponent).join("/")}`;
  }
  getPublicUrl(key: string): string | null {
    const safe = sanitizeStorageKey(key);
    const base = this.publicBaseUrl.replace(/\/$/, "");
    return `${base}/${safe.split("/").map(encodeURIComponent).join("/")}`;
  }
  async deleteObject(key: string): Promise<void> {
    const fs = await import("node:fs/promises");
    const full = await this.resolve(key);
    await fs.unlink(full).catch(() => undefined);
  }
}

let _provider: StorageProvider | null = null;

function missingTigrisConfig(): string[] {
  const missing: string[] = [];
  if (!config.tigrisEndpoint) missing.push("TIGRIS_ENDPOINT");
  if (!config.tigrisBucket) missing.push("TIGRIS_BUCKET");
  if (!config.tigrisAccessKeyId) missing.push("TIGRIS_ACCESS_KEY_ID");
  if (!config.tigrisSecretAccessKey) missing.push("TIGRIS_SECRET_ACCESS_KEY");
  return missing;
}

export function getStorageProvider(): StorageProvider {
  if (_provider) return _provider;
  const driver = config.storageDriver;

  if (driver === "tigris" || driver === "s3") {
    const missing = missingTigrisConfig();
    if (missing.length) {
      throw new Error(`Storage driver "${driver}" requires config: ${missing.join(", ")}`);
    }
    _provider = new S3StorageProvider({
      endpoint: config.tigrisEndpoint,
      region: config.tigrisRegion,
      bucket: config.tigrisBucket,
      accessKeyId: config.tigrisAccessKeyId!,
      secretAccessKey: config.tigrisSecretAccessKey!,
      publicBaseUrl: config.tigrisPublicBaseUrl,
      forcePathStyle: driver === "s3",
    });
    return _provider;
  }

  if (driver === "local-s3") {
    // Explicit local S3-compatible dev/test (e.g. MinIO). Not production.
    _provider = new S3StorageProvider({
      endpoint: config.tigrisEndpoint || "http://localhost:9000",
      region: config.tigrisRegion,
      bucket: config.tigrisBucket || "tandausaha",
      accessKeyId: config.tigrisAccessKeyId || "minioadmin",
      secretAccessKey: config.tigrisSecretAccessKey || "minioadmin",
      publicBaseUrl: config.tigrisPublicBaseUrl,
      forcePathStyle: true,
    });
    return _provider;
  }

  if (driver === "local") {
    if (config.isProd) {
      throw new Error("STORAGE_DRIVER=local is not allowed in production. Configure Tigris (STORAGE_DRIVER=tigris).");
    }
    _provider = new LocalDiskStorageProvider(config.localStoragePath, config.localStoragePublicUrl);
    return _provider;
  }

  throw new Error(`Unknown STORAGE_DRIVER "${driver}". Use local, local-s3, or tigris.`);
}

export function setStorageProviderForTests(provider: StorageProvider | null) {
  _provider = provider;
}

export async function saveUpload(file: File, prefix: string, opts?: { isPublic?: boolean }): Promise<StoredFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = extForMime(file.type);
  const key = sanitizeStorageKey(`${prefix}/${Date.now()}-${randomToken(8)}.${ext}`);
  const provider = getStorageProvider();
  await provider.putObject({ key, body: bytes, contentType: file.type, isPublic: opts?.isPublic });
  const url = opts?.isPublic ? provider.getPublicUrl(key) : null;
  return { key, url, mimeType: file.type, size: file.size, originalName: sanitizeName(file.name) };
}

export async function getObject(key: string): Promise<{ body: Uint8Array; contentType: string } | null> {
  return getStorageProvider().getObject(key);
}

export async function getSignedDownloadUrl(key: string, expiresInSeconds = 300): Promise<string> {
  return getStorageProvider().getSignedDownloadUrl({ key, expiresInSeconds });
}

export async function deleteObject(key: string): Promise<void> {
  await getStorageProvider().deleteObject(key);
}

// Test helper: isolated temp-dir local storage adapter (real filesystem, no Tigris).
export async function createTempLocalStorageProvider() {
  const fs = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tandausaha-storage-"));
  const provider = new LocalDiskStorageProvider(root, "http://localhost:3001/uploads");
  return {
    provider,
    root,
    async cleanup() { await fs.rm(root, { recursive: true, force: true }); },
  };
}

// Test helper: in-memory provider (no network, no disk)
export function createMemoryStorageProvider(): StorageProvider & { objects: Map<string, { body: Uint8Array; contentType: string }> } {
  const objects = new Map<string, { body: Uint8Array; contentType: string }>();
  return {
    objects,
    async putObject(args) { objects.set(sanitizeStorageKey(args.key), { body: args.body, contentType: args.contentType }); },
    async getObject(key) { return objects.get(sanitizeStorageKey(key)) ?? null; },
    async getSignedDownloadUrl({ key }) { const safe = sanitizeStorageKey(key); if (!objects.has(safe)) throw new Error("not found"); return `https://signed.local/${encodeURIComponent(safe)}?exp=300`; },
    getPublicUrl(key) { return `https://public.local/${sanitizeStorageKey(key)}`; },
    async deleteObject(key) { objects.delete(sanitizeStorageKey(key)); },
  };
}
