import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

function minifyHtmlPlugin(): Plugin {
  return {
    name: "minify-html",
    apply: "build",
    transformIndexHtml(html) {
      return html
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/>\s+</g, "><")
        .replace(/\s{2,}/g, " ")
        .trim();
    },
  };
}

export default defineConfig(({ mode }) => ({
  envDir: mode === "production" ? "." : "../../",
  plugins: [react(), minifyHtmlPlugin()],
  optimizeDeps: {
    include: ["react", "react-dom", "react-router-dom", "@supabase/supabase-js"],
  },
  build: {
    target: "es2022",
    modulePreload: { polyfill: false },
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("@supabase/")) return "supabase";
          if (
            id.includes("/node_modules/react/") ||
            id.includes("/node_modules/react-dom/") ||
            id.includes("/node_modules/react-router")
          ) {
            return "react-vendor";
          }
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:3001",
      "/uploads": "http://localhost:3001",
      "/health": "http://localhost:3001",
      "/ready": "http://localhost:3001",
    },
  },
}));
