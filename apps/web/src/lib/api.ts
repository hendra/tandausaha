import { PUBLIC_API_URL } from "./env";

type Fetcher = { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };

export async function fetchApi(path: string, init?: RequestInit): Promise<Response> {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  try {
    // @ts-expect-error cloudflare:workers is provided by the Cloudflare Workers runtime
    const mod = (await import("cloudflare:workers")) as { env?: { API?: Fetcher } };
    if (mod?.env?.API) {
      return await mod.env.API.fetch(`https://tandausaha-api.internal${cleanPath}`, init);
    }
  } catch {
    // Fallback to HTTP outside Cloudflare Workers or when API service binding is absent.
  }
  return await fetch(`${PUBLIC_API_URL}${cleanPath}`, init);
}
