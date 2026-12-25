import { describe, expect, it } from "vitest";
import { app } from "../src/app.js";

describe("app", () => {
  it("GET /health returns ok", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(json.ok).toBe(true);
    expect(json.data.status).toBe("ok");
  });

  it("GET unknown route returns 404", async () => {
    const res = await app.request("/nope");
    expect(res.status).toBe(404);
  });
});
