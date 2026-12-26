import type { APIRoute } from "astro";
import { PUBLIC_APP_URL } from "../lib/env";
import { fetchApi } from "../lib/api";
import { BLOG_POSTS } from "../data/blog";

export const GET: APIRoute = async () => {
  const site = PUBLIC_APP_URL;
  const staticPaths = ["/", "/direktori", "/blog", "/panduan", "/tentang", "/harga", "/kebijakan-privasi", "/syarat-dan-ketentuan"];
  let businesses: { slug: string; updatedAt: string }[] = [];
  try {
    const res = await fetchApi("/api/public/sitemap-businesses");
    const json = await res.json();
    if (json.ok) businesses = json.data;
  } catch {}

  const urls = [
    ...staticPaths.map((p) => `<url><loc>${site}${p}</loc></url>`),
    ...BLOG_POSTS.map(
      (post) => `<url><loc>${site}/blog/${encodeURIComponent(post.slug)}</loc><lastmod>${post.updatedAt}</lastmod></url>`,
    ),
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
