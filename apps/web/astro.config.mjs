import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";

export default defineConfig({
  output: "server",
  compressHTML: true,
  build: {
    inlineStylesheets: "auto",
    format: "file",
  },
  prefetch: {
    prefetchAll: false,
    defaultStrategy: "hover",
  },
  adapter: cloudflare({
    imageService: "compile",
  }),
  server: { port: 4321, host: true },
  trailingSlash: "never",
});
