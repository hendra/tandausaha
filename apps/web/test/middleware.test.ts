import { describe, expect, it } from "vitest";
import { trailingSlashRedirect } from "../src/middleware.trailing-slash";

describe("trailing slash redirect", () => {
  it("301-redirects trailing slash paths to slashless and preserves query", () => {
    const res = trailingSlashRedirect(new URL("https://example.com/direktori/?q=kopi&page=2"), "GET");
    expect(res?.status).toBe(301);
    expect(res?.headers.get("location")).toBe("/direktori?q=kopi&page=2");
  });

  it("does not redirect root path", () => {
    const res = trailingSlashRedirect(new URL("https://example.com/"), "GET");
    expect(res).toBeNull();
  });

  it("does not redirect slashless paths", () => {
    const res = trailingSlashRedirect(new URL("https://example.com/harga"), "GET");
    expect(res).toBeNull();
  });

  it("does not redirect file-like asset paths", () => {
    const res = trailingSlashRedirect(new URL("https://example.com/favicon.ico/"), "GET");
    expect(res).toBeNull();
  });

  it("does not redirect POST requests", () => {
    const res = trailingSlashRedirect(new URL("https://example.com/direktori/"), "POST");
    expect(res).toBeNull();
  });
});
