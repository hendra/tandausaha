/**
 * Permanent redirect for trailing-slash URLs.
 * Astro is configured with trailingSlash: 'never', but we also enforce a 301 at
 * runtime so hosting/adapter behavior is explicit and query strings are preserved.
 * Skips root, Astro internals, and file-like asset paths.
 */
export function trailingSlashRedirect(url: URL, method: string): Response | null {
  const { pathname, search } = url;
  if ((method === "GET" || method === "HEAD") && pathname.length > 1 && pathname.endsWith("/")) {
    const lastSegment = pathname.split("/").filter(Boolean).pop() ?? "";
    const looksLikeFile = lastSegment.includes(".");
    const isInternal = pathname.startsWith("/_");
    if (!looksLikeFile && !isInternal) {
      return new Response(null, {
        status: 301,
        headers: { Location: pathname.slice(0, -1) + search },
      });
    }
  }
  return null;
}
