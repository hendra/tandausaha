import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { createMemoryStorageProvider, createTempLocalStorageProvider, isAllowedDocument, isAllowedImage, sanitizeStorageKey, setStorageProviderForTests, saveUpload, getSignedDownloadUrl, deleteObject } from "../src/lib/storage.js";

describe("storage interface (local/test adapters)", () => {
  afterEach(() => setStorageProviderForTests(null));

  it("rejects path traversal / invalid keys", () => {
    expect(() => sanitizeStorageKey("../secret.pdf")).toThrow();
    expect(() => sanitizeStorageKey("a/../../b")).toThrow();
    expect(() => sanitizeStorageKey("/abs/path")).not.toThrow(); // normalized
    expect(() => sanitizeStorageKey("ok/file.pdf")).not.toThrow();
    expect(() => sanitizeStorageKey("..\\secret")).toThrow();
  });

  it("enforces image/document type and size validation helpers", () => {
    const img = new File([new Uint8Array([1,2,3])], "a.png", { type: "image/png" });
    const pdf = new File([new Uint8Array([1,2,3])], "a.pdf", { type: "application/pdf" });
    const exe = new File([new Uint8Array([1,2,3])], "a.exe", { type: "application/octet-stream" });
    const big = new File([new Uint8Array(6 * 1024 * 1024)], "big.png", { type: "image/png" });
    expect(isAllowedImage(img)).toBe(true);
    expect(isAllowedImage(pdf)).toBe(false);
    expect(isAllowedImage(exe)).toBe(false);
    expect(isAllowedImage(big)).toBe(false);
    expect(isAllowedDocument(pdf)).toBe(true);
    expect(isAllowedDocument(img)).toBe(true);
    expect(isAllowedDocument(exe)).toBe(false);
  });

  it("memory adapter keeps private object non-public and supports signed URL + cleanup", async () => {
    const mem = createMemoryStorageProvider();
    setStorageProviderForTests(mem);
    const stored = await saveUpload(new File(["hello"], "doc.pdf", { type: "application/pdf" }), "workspaces/ws1/verification", { isPublic: false });
    expect(stored.url).toBeNull();
    expect(mem.objects.has(stored.key)).toBe(true);
    const signed = await getSignedDownloadUrl(stored.key, 300);
    expect(signed).toContain("signed.local");
    await deleteObject(stored.key);
    expect(mem.objects.has(stored.key)).toBe(false);
  });

  it("temp local adapter isolates files and cleans up (no Tigris required)", async () => {
    const tmp = await createTempLocalStorageProvider();
    setStorageProviderForTests(tmp.provider);
    try {
      const stored = await saveUpload(new File(["hello"], "logo.png", { type: "image/png" }), "workspaces/ws2/logo", { isPublic: true });
      expect(stored.url).toContain("workspaces/ws2/logo");
      await deleteObject(stored.key);
      // deleting again is safe
      await deleteObject(stored.key);
    } finally {
      await tmp.cleanup();
      setStorageProviderForTests(null);
    }
  });

  it("production fails safely when STORAGE_DRIVER=local (no silent fallback)", async () => {
    const { execSync } = await import("node:child_process");
    const code = `process.env.NODE_ENV='production';process.env.STORAGE_DRIVER='local';process.env.DATABASE_URL='postgres://x:x@localhost:5432/x';process.env.SESSION_SECRET='test-secret-min-32-chars-long-0000';import('./src/lib/storage.ts').then(m=>{try{m.getStorageProvider();console.log('NO_THROW')}catch(e){console.log('THREW:'+e.message)}}).catch(e=>{console.log('ERR:'+e.message)})`;
    const out = execSync(`bun -e ${JSON.stringify(code)}`, { cwd: process.cwd().endsWith('/apps/api') ? process.cwd() : process.cwd() + '/apps/api', env: { ...process.env, NODE_ENV: 'production', STORAGE_DRIVER: 'local' }, encoding: 'utf8' });
    expect(out).toContain("THREW:");
    expect(out).not.toContain("NO_THROW");
  });

  it("rejects path traversal on save/delete via storage key validation", async () => {
    const mem = createMemoryStorageProvider();
    setStorageProviderForTests(mem);
    await expect(getSignedDownloadUrl("../etc/passwd")).rejects.toThrow();
    await expect(deleteObject("../../x")).rejects.toThrow();
  });
});
