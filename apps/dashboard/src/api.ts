import { supabase } from "./lib/supabase";

export type ApiResult<T> =
  { ok: true; data: T } | { ok: false; error: { message: string; details?: unknown } };

const BASE = import.meta.env.VITE_API_URL ?? "";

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
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  const json = (await res
    .json()
    .catch(() => ({ ok: false, error: { message: "Respons tidak valid." } }))) as ApiResult<T>;
  if (!res.ok || !json.ok) {
    const msg = !json.ok ? json.error.message : `Permintaan gagal (${res.status})`;
    throw new Error(msg);
  }
  return json.data;
}

export function getError(err: unknown): string {
  return err instanceof Error ? err.message : "Terjadi kesalahan.";
}
