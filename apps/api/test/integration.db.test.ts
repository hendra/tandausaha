import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runner } from "node-pg-migrate";

const TEST_DB = process.env.TEST_DATABASE_URL;
if (!TEST_DB) {
  throw new Error(
    "TEST_DATABASE_URL is required for DB integration tests (use a dedicated local test database).",
  );
}
// Safety guard: tests reset schema. Never point at production/Supabase-hosted DB by accident.
if (/(supabase\.co|supabase\.com|pooler\.supabase)/i.test(TEST_DB) && process.env.ALLOW_REMOTE_TEST_DB !== "1") {
  throw new Error("Refusing to run destructive integration tests against a Supabase/remote DB. Use a dedicated local test database.");
}

// Point the app at the dedicated test database BEFORE importing app modules.
process.env.DATABASE_URL = TEST_DB;
process.env.NODE_ENV = "test";
process.env.APP_BASE_URL = process.env.APP_BASE_URL || "http://localhost:4321";
process.env.DASHBOARD_BASE_URL = process.env.DASHBOARD_BASE_URL || "http://localhost:5173";
process.env.API_BASE_URL = process.env.API_BASE_URL || "http://localhost:3001";
process.env.CORS_ORIGINS = "http://localhost:4321,http://localhost:5173";
process.env.STORAGE_DRIVER = "local";
process.env.LOCAL_STORAGE_PATH = ".data/test-uploads";

type Json = any;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

let app: any;
let pool: Pool;
let closePool: () => Promise<void>;
let setSupabaseTokenVerifierForTests: any;
let createMemoryStorageProvider: any;
let setStorageProviderForTests: any;

async function migrateFresh(dbUrl: string) {
  const admin = new Pool({ connectionString: dbUrl });
  try {
    await admin.query("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
  } finally {
    await admin.end();
  }
  const client = new Pool({ connectionString: dbUrl });
  try {
    await client.query("SELECT 1");
    // Supabase local images include the authenticated/anon roles. Migration 002
    // references auth.uid() when those roles exist, so provide the standard
    // Supabase helper in dedicated test databases too.
    await client.query(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
      LANGUAGE sql STABLE
      AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    `);
    await runner({
      dbClient: client as any,
      direction: "up",
      dir: path.resolve(__dirname, "../migrations"),
      migrationsTable: "pgmigrations",
      singleTransaction: true,
    } as any);
  } finally {
    await client.end();
  }
}

async function json(res: Response): Promise<Json> {
  return (await res.json()) as any;
}

let userSeq = 0;
async function register(name: string, email: string, workspaceName: string) {
  userSeq++;
  const supabaseUserId = `00000000-0000-4000-8000-${String(userSeq).padStart(12, "0")}`;
  const token = `test-token-${supabaseUserId}`;
  // verifier maps token -> supabase user
  tokenMap.set(token, { id: supabaseUserId, email, user_metadata: { name } });
  // call bootstrap (auth middleware will create/link local user from token)
  const res = await app.request("/api/auth/bootstrap", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:5173", authorization: `Bearer ${token}` },
    body: JSON.stringify({ workspaceName, name }),
  });
  const body = await json(res);
  return { res, body, token, supabaseUserId };
}

async function authed(token: string, workspaceId?: string) {
  const h: Record<string, string> = { authorization: `Bearer ${token}`, origin: "http://localhost:5173" };
  if (workspaceId) h["x-workspace-id"] = workspaceId;
  return h;
}

const tokenMap = new Map<string, { id: string; email: string; user_metadata?: any }>();

describe("db integration (real app + dedicated local test database; auth adapter injected - not proof of real Supabase Auth/RLS)", () => {
  beforeAll(async () => {
    await migrateFresh(TEST_DB!);
    const mod = await import("../src/app.js");
    const db = await import("../src/db/pool.js");
    const supa = await import("../src/lib/supabase.js");
    const storage = await import("../src/lib/storage.js");
    app = mod.app;
    pool = new Pool({ connectionString: TEST_DB! });
    closePool = db.closePool;
    setSupabaseTokenVerifierForTests = supa.setSupabaseTokenVerifierForTests;
    setSupabaseTokenVerifierForTests(async (token: string) => tokenMap.get(token) ?? null);
    createMemoryStorageProvider = storage.createMemoryStorageProvider;
    setStorageProviderForTests = storage.setStorageProviderForTests;
  });

  afterAll(async () => {
    setSupabaseTokenVerifierForTests?.(null);
    setStorageProviderForTests(null);
    await pool?.end();
    await closePool?.();
  });

  it("bootstraps supabase-authenticated user and /me works (session refresh uses Supabase token)", async () => {
    const r = await register("Owner A", "a@example.test", "Toko A");
    expect(r.res.status).toBe(201);
    expect(r.body.ok).toBe(true);
    expect(r.body.data.workspace.name).toBe("Toko A");

    const me = await app.request("/api/auth/me", { headers: { authorization: `Bearer ${r.token}` } });
    const meBody = await json(me);
    expect(me.status).toBe(200);
    expect(meBody.data.user.email).toBe("a@example.test");
    expect(meBody.data.workspaces.length).toBeGreaterThanOrEqual(1);
  });

  it("enforces tenant isolation (member of workspace A cannot read workspace B)", async () => {
    const a = await register("Owner A2", "a2@example.test", "Toko A2");
    const b = await register("Owner B", "b@example.test", "Toko B");
    const wsA = a.body.data.workspace.id;
    const wsB = b.body.data.workspace.id;
    expect(wsA).not.toBe(wsB);

    const res = await app.request(`/api/workspaces/${wsB}`, { headers: await authed(a.token) });
    const body = await json(res);
    expect(res.status).toBe(403);
    expect(body.ok).toBe(false);

    const inv = await app.request(`/api/workspaces/${wsB}/invoices`, { headers: await authed(a.token) });
    expect(inv.status).toBe(403);

    const own = await app.request(`/api/workspaces/${wsA}`, { headers: await authed(a.token) });
    expect(own.status).toBe(200);
  });

  it("enforces role permissions for member vs owner", async () => {
    const owner = await register("Owner R", "owner-role@example.test", "Role WS");
    const member = await register("Member R", "member-role@example.test", "Member Personal");
    const wsId = owner.body.data.workspace.id;

    const add = await app.request(`/api/workspaces/${wsId}/members`, {
      method: "POST",
      headers: { ...(await authed(owner.token, wsId)), "content-type": "application/json" },
      body: JSON.stringify({ email: "member-role@example.test", role: "member" }),
    });
    expect(add.status).toBe(200);

    const publish = await app.request(`/api/workspaces/${wsId}/business/publish`, {
      method: "POST",
      headers: await authed(member.token, wsId),
    });
    const publishBody = await json(publish);
    expect(publish.status).toBe(403);
    expect(publishBody.ok).toBe(false);

    const cust = await app.request(`/api/workspaces/${wsId}/customers`, {
      method: "POST",
      headers: { ...(await authed(owner.token, wsId)), "content-type": "application/json" },
      body: JSON.stringify({ name: "Cust", email: "c@x.test" }),
    });
    const custBody = await json(cust);
    expect(cust.status).toBe(201);
    const invoice = await app.request(`/api/workspaces/${wsId}/invoices`, {
      method: "POST",
      headers: { ...(await authed(owner.token, wsId)), "content-type": "application/json" },
      body: JSON.stringify({
        customerId: custBody.data.id,
        customerName: "Cust",
        issueDate: "2026-12-25",
        dueDate: "2026-12-31",
        lines: [{ description: "Jasa", quantity: 1, unitPriceMinor: 100000 }],
      }),
    });
    const invBody = await json(invoice);
    expect(invoice.status).toBe(201);
    const issue = await app.request(`/api/workspaces/${wsId}/invoices/${invBody.data.id}/issue`, {
      method: "POST",
      headers: await authed(owner.token, wsId),
    });
    expect(issue.status).toBe(200);

    const voidRes = await app.request(`/api/workspaces/${wsId}/invoices/${invBody.data.id}/void`, {
      method: "POST",
      headers: { ...(await authed(member.token, wsId)), "content-type": "application/json" },
      body: JSON.stringify({ reason: "nope" }),
    });
    expect(voidRes.status).toBe(403);

    const ownerVoid = await app.request(`/api/workspaces/${wsId}/invoices/${invBody.data.id}/void`, {
      method: "POST",
      headers: { ...(await authed(owner.token, wsId)), "content-type": "application/json" },
      body: JSON.stringify({ reason: "test" }),
    });
    expect(ownerVoid.status).toBe(200);
  });

  it("private verification documents are not public; workspace-scoped; signed URL requires authz", async () => {
    const owner = await register("Owner V", "owner-verif@example.test", "Verif WS");
    const other = await register("Other V", "other-verif@example.test", "Other WS");
    const wsId = owner.body.data.workspace.id;

    const vr = await app.request(`/api/workspaces/${wsId}/verification`, {
      method: "POST",
      headers: { ...(await authed(owner.token, wsId)), "content-type": "application/json" },
      body: JSON.stringify({
        businessLegalName: "PT Contoh",
        businessType: "PT",
        contactName: "Owner V",
        contactEmail: "owner-verif@example.test",
        contactPhone: "08123456789",
        address: "Jl. Test 1",
        notes: "test",
        declarationAccepted: true,
      }),
    });
    const vrBody = await json(vr);
    expect(vr.status).toBe(201);
    const requestId = vrBody.data.id;

    const form = new FormData();
    form.append("file", new File(["%PDF-1.4 fake"], "doc.pdf", { type: "application/pdf" }));
    const up = await app.request(`/api/workspaces/${wsId}/verification/${requestId}/documents`, {
      method: "POST",
      headers: await authed(owner.token, wsId),
      body: form,
    });
    const upBody = await json(up);
    expect(up.status).toBe(201);
    expect(upBody.data.original_name).toBe("doc.pdf");

    // other workspace cannot list owner's verification requests
    const otherList = await app.request(`/api/workspaces/${wsId}/verification`, {
      headers: await authed(other.token, wsId),
    });
    expect(otherList.status).toBe(403);

    // other cannot get signed URL for owner's private doc
    const docId = upBody.data.id;
    const otherSigned = await app.request(`/api/workspaces/${wsId}/verification/${requestId}/documents/${docId}/url`, {
      headers: await authed(other.token, wsId),
    });
    expect(otherSigned.status).toBe(403);

    // owner can get short-lived signed URL (authorized)
    const signed = await app.request(`/api/workspaces/${wsId}/verification/${requestId}/documents/${docId}/url`, {
      headers: await authed(owner.token, wsId),
    });
    const signedBody = await json(signed);
    expect(signed.status).toBe(200);
    expect(typeof signedBody.data.url).toBe("string");
    expect(signedBody.data.url.length).toBeGreaterThan(10);
    // Tigris/S3 mode returns a real presigned URL; local dev returns an authorized local URL.
    expect(signedBody.data.expiresInSeconds).toBe(300);

    // public profile must not leak private doc fields
    const slugRes = await pool.query(`SELECT slug FROM business_profiles WHERE workspace_id=$1`, [wsId]);
    const slug = slugRes.rows[0].slug as string;
    await app.request(`/api/workspaces/${wsId}/business/publish`, { method: "POST", headers: await authed(owner.token, wsId) });
    const pub = await app.request(`/api/public/business/${slug}`);
    const pubBody = await json(pub);
    expect(pub.status).toBe(200);
    const serialized = JSON.stringify(pubBody);
    expect(serialized).not.toContain("doc.pdf");
    expect(serialized).not.toContain("file_key");
  });

  it("public profile visibility: only published non-suspended businesses are visible", async () => {
    const owner = await register("Owner P", "owner-pub@example.test", "Publik WS");
    const wsId = owner.body.data.workspace.id;
    const slugRes = await pool.query(`SELECT slug FROM business_profiles WHERE workspace_id=$1`, [wsId]);
    const slug = slugRes.rows[0].slug as string;

    const before = await app.request(`/api/public/business/${slug}`);
    expect(before.status).toBe(404);

    await app.request(`/api/workspaces/${wsId}/business/publish`, { method: "POST", headers: await authed(owner.token, wsId) });
    const after = await app.request(`/api/public/business/${slug}`);
    const afterBody = await json(after);
    expect(after.status).toBe(200);
    expect(afterBody.data.slug).toBe(slug);

    await pool.query(`UPDATE workspaces SET suspended_at=now() WHERE id=$1`, [wsId]);
    const suspended = await app.request(`/api/public/business/${slug}`);
    expect(suspended.status).toBe(404);

    const dir = await app.request(`/api/public/directory?q=Publik`);
    const dirBody = await json(dir);
    expect(dirBody.data.items.find((i: any) => i.slug === slug)).toBeUndefined();

    await pool.query(`UPDATE workspaces SET suspended_at=NULL WHERE id=$1`, [wsId]);
  });

  it("private Tigris/S3 objects use signed URLs and are not publicly exposed (injectable provider)", async () => {
    const mem = createMemoryStorageProvider();
    setStorageProviderForTests(mem);
    try {
      const owner = await register("Owner T", "owner-tigris@example.test", "Tigris WS");
      const wsId = owner.body.data.workspace.id;
      const vr = await app.request(`/api/workspaces/${wsId}/verification`, {
        method: "POST",
        headers: { ...(await authed(owner.token, wsId)), "content-type": "application/json" },
        body: JSON.stringify({ businessLegalName:"PT Tigris", businessType:"PT", contactName:"Owner T", contactEmail:"owner-tigris@example.test", contactPhone:"08123456789", address:"Jl. Tigris 1", declarationAccepted:true }),
      });
      const vrBody = await json(vr);
      const form = new FormData();
      form.append("file", new File(["secret"], "secret.pdf", { type: "application/pdf" }));
      const up = await app.request(`/api/workspaces/${wsId}/verification/${vrBody.data.id}/documents`, { method:"POST", headers: await authed(owner.token, wsId), body: form });
      const upBody = await json(up);
      expect(up.status).toBe(201);
      // Private object: no public URL is returned (file_url is null in DB / not exposed as public URL)
      expect(upBody.data.file_url ?? null).toBeNull();
      const signed = await app.request(`/api/workspaces/${wsId}/verification/${vrBody.data.id}/documents/${upBody.data.id}/url`, { headers: await authed(owner.token, wsId) });
      const signedBody = await json(signed);
      expect(signed.status).toBe(200);
      expect(signedBody.data.url).toContain("https://signed.local/");
    } finally {
      setStorageProviderForTests(null);
    }
  });

  it("invoice access is scoped to workspace and public token is revocable", async () => {
    const a = await register("Owner IA", "inv-a@example.test", "Inv A");
    const b = await register("Owner IB", "inv-b@example.test", "Inv B");
    const wsA = a.body.data.workspace.id;
    const wsB = b.body.data.workspace.id;

    const cust = await app.request(`/api/workspaces/${wsA}/customers`, {
      method: "POST",
      headers: { ...(await authed(a.token, wsA)), "content-type": "application/json" },
      body: JSON.stringify({ name: "Cust A", email: "ca@x.test" }),
    });
    const custBody = await json(cust);
    const inv = await app.request(`/api/workspaces/${wsA}/invoices`, {
      method: "POST",
      headers: { ...(await authed(a.token, wsA)), "content-type": "application/json" },
      body: JSON.stringify({
        customerId: custBody.data.id,
        customerName: "Cust A",
        issueDate: "2026-12-25",
        dueDate: "2026-12-31",
        lines: [{ description: "Jasa", quantity: 2, unitPriceMinor: 50000 }],
      }),
    });
    const invBody = await json(inv);
    expect(inv.status).toBe(201);
    const invoiceId = invBody.data.id;

    const cross = await app.request(`/api/workspaces/${wsA}/invoices/${invoiceId}`, { headers: await authed(b.token, wsA) });
    expect(cross.status).toBe(403);
    const cross2 = await app.request(`/api/workspaces/${wsB}/invoices/${invoiceId}`, { headers: await authed(b.token, wsB) });
    expect(cross2.status).toBe(404);

    await app.request(`/api/workspaces/${wsA}/invoices/${invoiceId}/issue`, { method: "POST", headers: await authed(a.token, wsA) });
    const linkRes = await app.request(`/api/workspaces/${wsA}/invoices/${invoiceId}/public-link`, { method: "POST", headers: await authed(a.token, wsA) });
    const linkBody = await json(linkRes);
    expect(linkRes.status).toBe(200);

    const pub = await app.request(`/api/public/invoice/${linkBody.data.token}`);
    const pubBody = await json(pub);
    expect(pub.status).toBe(200);
    expect(pubBody.data.invoiceNumber).toMatch(/^INV-/);
    expect(pubBody.data.totalMinor).toBe(100000);

    const badLink = await app.request(`/api/workspaces/${wsA}/invoices/${invoiceId}/public-link`, { method: "POST", headers: await authed(b.token, wsA) });
    expect(badLink.status).toBe(403);

    const revoke = await app.request(`/api/workspaces/${wsA}/invoices/${invoiceId}/public-link/revoke`, { method: "POST", headers: await authed(a.token, wsA) });
    expect(revoke.status).toBe(200);
    const afterRevoke = await app.request(`/api/public/invoice/${linkBody.data.token}`);
    expect(afterRevoke.status).toBe(404);
  });

  it("one account can own multiple workspaces with exactly one business profile each", async () => {
    const account = await register("Owner Multi", "owner-multi@example.test", "Toko Utama");
    expect(account.res.status).toBe(201);
    const ws1 = account.body.data.workspace.id as string;

    const createWs = async (name: string) =>
      app.request("/api/workspaces", {
        method: "POST",
        headers: { ...(await authed(account.token)), "content-type": "application/json" },
        body: JSON.stringify({ name }),
      });

    const secondRes = await createWs("Cabang Dua");
    const secondBody = await json(secondRes);
    expect(secondRes.status).toBe(201);
    const ws2 = secondBody.data.id as string;
    expect(ws2).not.toBe(ws1);

    const duplicateNameRes = await createWs("Toko Utama");
    const duplicateNameBody = await json(duplicateNameRes);
    expect(duplicateNameRes.status).toBe(201);
    const ws3 = duplicateNameBody.data.id as string;

    const me = await app.request("/api/auth/me", { headers: await authed(account.token) });
    const meBody = await json(me);
    const mine = meBody.data.workspaces.filter((w: any) => [ws1, ws2, ws3].includes(w.workspaceId));
    expect(mine).toHaveLength(3);
    expect(mine.every((w: any) => w.businessName && w.businessSlug)).toBe(true);

    const counts = await pool.query(
      `SELECT workspace_id, COUNT(*)::int AS count
       FROM business_profiles
       WHERE workspace_id = ANY($1::uuid[])
       GROUP BY workspace_id`,
      [[ws1, ws2, ws3]],
    );
    expect(counts.rows).toHaveLength(3);
    expect(counts.rows.every((row: any) => row.count === 1)).toBe(true);

    const slugs = await pool.query(
      `SELECT workspace_id, slug FROM business_profiles WHERE workspace_id = ANY($1::uuid[])`,
      [[ws1, ws2, ws3]],
    );
    expect(new Set(slugs.rows.map((row: any) => row.slug)).size).toBe(3);

    await expect(
      pool.query(
        `INSERT INTO business_profiles (workspace_id, name, slug) VALUES ($1, $2, $3)`,
        [ws2, "Profil Kedua", "profil-kedua-tidak-boleh-ada"],
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("stores and returns Threads on the business profile publicly", async () => {
    const owner = await register("Owner Threads", "owner-threads@example.test", "Threads WS");
    const wsId = owner.body.data.workspace.id as string;

    const currentRes = await app.request(`/api/workspaces/${wsId}/business`, {
      headers: await authed(owner.token, wsId),
    });
    const current = await json(currentRes);
    expect(currentRes.status).toBe(200);

    const updateRes = await app.request(`/api/workspaces/${wsId}/business`, {
      method: "PUT",
      headers: { ...(await authed(owner.token, wsId)), "content-type": "application/json" },
      body: JSON.stringify({
        ...current.data,
        threads: "  @usahathreads  ",
        isPublished: true,
      }),
    });
    const updated = await json(updateRes);
    expect(updateRes.status).toBe(200);
    expect(updated.data.threads).toBe("@usahathreads");

    const publicRes = await app.request(`/api/public/business/${updated.data.slug}`);
    const publicBody = await json(publicRes);
    expect(publicRes.status).toBe(200);
    expect(publicBody.data.threads).toBe("@usahathreads");
  });
});
