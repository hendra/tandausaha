import { describe, expect, it } from "vitest";
import { businessProfileSchema } from "../src/validation.js";

const baseProfile = {
  name: "Kopi Nusantara",
  slug: "kopi-nusantara",
};

describe("businessProfileSchema Threads field", () => {
  it("trims and keeps the Threads handle", () => {
    const parsed = businessProfileSchema.parse({
      ...baseProfile,
      threads: "  @kopinusantara  ",
    });
    expect(parsed.threads).toBe("@kopinusantara");
  });

  it("defaults Threads to an empty string when omitted", () => {
    const parsed = businessProfileSchema.parse(baseProfile);
    expect(parsed.threads).toBe("");
  });

  it("rejects a Threads value longer than 100 characters", () => {
    const result = businessProfileSchema.safeParse({
      ...baseProfile,
      threads: "a".repeat(101),
    });
    expect(result.success).toBe(false);
  });
});
