import { describe, expect, it } from "vitest";
import { normalizeSlug, validateSlug, isReservedSlug } from "../src/slug.js";

describe("slug", () => {
  it("normalizes names", () => {
    expect(normalizeSlug("Toko Budi & Sari")).toBe("toko-budi-sari");
    expect(normalizeSlug("  Kafé  Jaya!!! ")).toBe("kafe-jaya");
  });

  it("rejects reserved slugs", () => {
    expect(isReservedSlug("admin")).toBe(true);
    expect(validateSlug("admin").ok).toBe(false);
  });

  it("validates slug", () => {
    expect(validateSlug("toko-budi").ok).toBe(true);
    expect(validateSlug("ab").ok).toBe(false);
  });
});
