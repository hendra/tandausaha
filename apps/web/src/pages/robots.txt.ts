import type { APIRoute } from "astro";
import { PUBLIC_APP_URL } from "../lib/env";
export const prerender = true;
export const GET: APIRoute = () => {
  const site = PUBLIC_APP_URL;
  return new Response(
    `User-agent: *\nAllow: /\nDisallow: /invoice/\nSitemap: ${site}/sitemap.xml\n`,
    {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=3600, s-maxage=86400",
      },
    },
  );
};
