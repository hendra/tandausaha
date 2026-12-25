import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { app } from "./app.js";
import { config } from "./config.js";

// Node/dev entrypoint. Wraps the shared app and serves local uploads when STORAGE_DRIVER=local.
const nodeApp = new Hono();

if (config.storageDriver === "local") {
  nodeApp.use(
    "/uploads/*",
    serveStatic({
      root: "./",
      rewriteRequestPath: (p) =>
        p.replace(/^\/uploads/, `/${config.localStoragePath.replace(/^\.\//, "")}`),
    }),
  );
}

nodeApp.route("/", app);

serve({ fetch: nodeApp.fetch, port: config.port, hostname: config.host }, (info) => {
  console.log(`TandaUsaha API running on http://${config.host}:${info.port}`);
});
