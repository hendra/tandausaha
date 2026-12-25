import { supabase } from "./lib/supabase";

export type ApiResult<T> =
  { ok: true; data: T } | { ok: false; error: { message: string; details?: unknown } };

const isLocalHost =
  typeof window !== "undefined" &&
  (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

const BASE = (
  import.meta.env.VITE_API_URL ||
  (isLocalHost ? "" : "https://tandausaha-api.nicholash3ndra.workers.dev")
).replace(/\/$/, "");

export const PUBLIC_APP_URL = (
  import.meta.env.VITE_APP_URL ||
  import.meta.env.VITE_PUBLIC_WEB_URL ||
  (isLocalHost ? "http://localhost:4321" : "https://tandausaha-web.nicholash3ndra.workers.dev")
).replace(/\/$/, "");

async function authHeaders(): Promise<Headers> {
  const headers = new Headers();
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }
  return headers;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = await authHeaders();
  const initHeaders = new Headers(init.headers);
  initHeaders.forEach((v, k) => headers.set(k, v));
  if (!(init.body instanceof FormData) && !headers.has("Content-Type") && init.method && init.method !== "GET") {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(`${BASE}${path}`, { cache: "no-store", ...init, headers });
  const json = (await res
    .json()
    .catch(() => ({ ok: false, error: { message: "Respons tidak valid." } }))) as ApiResult<T>;
  if (!res.ok || !json.ok) {
    const msg = !json.ok ? json.error.message : `Permintaan gagal (${res.status})`;
    throw new Error(msg);
  }
  return json.data;
}

export async function openApiBlob(path: string, filename?: string): Promise<void> {
  const headers = await authHeaders();
  const res = await fetch(`${BASE}${path}`, { headers });
  if (!res.ok) {
    const json = (await res.json().catch(() => null)) as ApiResult<unknown> | null;
    const msg = json && !json.ok ? json.error.message : `Gagal mengunduh berkas (${res.status})`;
    throw new Error(msg);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const win = window.open(url, "_blank", "noopener,noreferrer");
  if (!win) {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename ?? "dokumen";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function getError(err: unknown): string {
  return err instanceof Error ? err.message : "Terjadi kesalahan.";
}
