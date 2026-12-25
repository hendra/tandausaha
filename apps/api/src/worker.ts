import { app } from "./app.js";

// Cloudflare Workers entrypoint (Hono app is runtime-agnostic).
export default {
  fetch: app.fetch,
};
