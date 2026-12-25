import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "../config.js";

export type SupabaseAuthUser = { id: string; email?: string | null; user_metadata?: Record<string, unknown> };

let _admin: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient {
  if (_admin) return _admin;
  const url = config.supabaseUrl;
  const key = config.supabaseServiceRoleKey || config.supabaseAnonKey;
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or anon key) are required for Supabase Auth");
  _admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return _admin;
}

export function setSupabaseAdminForTests(client: SupabaseClient | null) {
  _admin = client;
}

export async function verifySupabaseAccessToken(token: string): Promise<SupabaseAuthUser | null> {
  // Test/local injection hook
  if (_verifyOverride) return _verifyOverride(token);
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) return null;
    return { id: data.user.id, email: data.user.email, user_metadata: data.user.user_metadata as any };
  } catch {
    return null;
  }
}

let _verifyOverride: ((token: string) => Promise<SupabaseAuthUser | null>) | null = null;
export function setSupabaseTokenVerifierForTests(fn: ((token: string) => Promise<SupabaseAuthUser | null>) | null) {
  _verifyOverride = fn;
}

export function hasSupabaseTokenVerifierOverride(): boolean {
  return _verifyOverride !== null;
}
