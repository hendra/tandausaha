const isProd = import.meta.env.PROD;

export const PUBLIC_APP_URL = (
  import.meta.env.PUBLIC_APP_URL ||
  (isProd ? "https://tandausaha-web.nicholash3ndra.workers.dev" : "http://localhost:4321")
).replace(/\/$/, "");

export const PUBLIC_DASHBOARD_URL = (
  import.meta.env.PUBLIC_DASHBOARD_URL ||
  (isProd ? "https://tandausaha-dashboard.nicholash3ndra.workers.dev" : "http://localhost:5173")
).replace(/\/$/, "");

export const PUBLIC_API_URL = (
  import.meta.env.PUBLIC_API_URL ||
  (isProd ? "https://tandausaha-api.nicholash3ndra.workers.dev" : "http://localhost:3001")
).replace(/\/$/, "");
