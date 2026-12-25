import type { APIRoute } from "astro";

export const GET: APIRoute = async () => {
  const site = (import.meta.env.PUBLIC_APP_URL ?? "http://localhost:4321").replace(/\/$/, "");
  const apiBase = import.meta.env.PUBLIC_API_URL ?? "http://localhost:3001";
  const staticPaths = ["/", "/direktori", "/harga", "/privasi", "/syarat"];
  let businesses: { slug: string; updatedAt: string }[] = [];
  try {
    const res = await fetch(`${apiBase}/api/public/sitemap-businesses`);
    const json = await res.json();
    if (json.ok) businesses = json.data;
  } catch {}

  const urls = [
    ...staticPaths.map((p) => `<url><loc>${site}${p}</loc></url>`),
    ...businesses.map(
      (b) =>
        `<url><loc>${site}/${encodeURIComponent(b.slug)}</loc><lastmod>${new Date(b.updatedAt).toISOString().slice(0, 10)}</lastmod></url>`,
    ),
  ].join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`;
  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600",
    },
  });
};
