import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { verifySignature } from "../src/routes/whatsapp.js";

describe("whatsapp webhook signature", () => {
  it("accepts valid signature", () => {
    const secret = "topsecret";
    const body = JSON.stringify({ eventId: "evt_1", workspaceId: "ws1", from: "6281", text: "hi" });
    const sig = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
    expect(verifySignature(secret, body, sig)).toBe(true);
  });

  it("rejects invalid signature", () => {
    expect(verifySignature("topsecret", "{}", "sha256=bad")).toBe(false);
    expect(verifySignature("topsecret", "{}", undefined)).toBe(false);
  });
});
