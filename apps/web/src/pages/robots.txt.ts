import type { APIRoute } from "astro";
export const prerender = true;
export const GET: APIRoute = () => {
  const site = (import.meta.env.PUBLIC_APP_URL ?? "http://localhost:4321").replace(/\/$/, "");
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
