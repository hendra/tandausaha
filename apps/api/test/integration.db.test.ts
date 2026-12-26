import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { spawnSync } from "node:child_process";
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
    form.append("file", new File(["fake-png"], "doc.png", { type: "image/png" }));
    const up = await app.request(`/api/workspaces/${wsId}/verification/${requestId}/documents`, {
      method: "POST",
      headers: await authed(owner.token, wsId),
      body: form,
    });
    const upBody = await json(up);
    expect(up.status).toBe(201);
    expect(upBody.data.original_name).toBe("doc.png");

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
      form.append("file", new File(["secret"], "secret.png", { type: "image/png" }));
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

  it("imports unclaimed profile, supports claim review, and blocks overwrite/duplicate approval", async () => {
    // Create admin user (platform admin via DB flag)
    const admin = await register("Admin", "admin-claim@example.test", "Admin WS");
    await pool.query(`UPDATE users SET is_platform_admin=true WHERE email=$1`, ["admin-claim@example.test"]);

    // Simulate imported unclaimed profile (no memberships)
    const ws = await pool.query(
      `INSERT INTO workspaces (name, plan_id, created_by, is_system, system_kind)
       VALUES ('[Imported] Warung Contoh','free',NULL,true,'imported_unclaimed_profile') RETURNING id`,
    );
    const wsId = ws.rows[0].id as string;
    const bp = await pool.query(
      `INSERT INTO business_profiles (workspace_id,name,slug,description,category,location,is_published,verification_badge,claim_status,source_kind)
       VALUES ($1,'Warung Contoh','warung-contoh-unclaimed','Deskripsi sumber publik.','Kuliner & F&B','Bandung, Jawa Barat',true,'self_declared','unclaimed','imported_public') RETURNING id`,
      [wsId],
    );
    const profileId = bp.rows[0].id as string;

    // Public listing shows unclaimed
    const dir = await app.request(`/api/public/directory?q=Warung%20Contoh`);
    const dirBody = await json(dir);
    expect(dir.status).toBe(200);
    const item = dirBody.data.items.find((x: any) => x.slug === "warung-contoh-unclaimed");
    expect(item).toBeTruthy();
    expect(item.claimStatus).toBe("unclaimed");

    // Public profile shows unclaimed
    const pub = await app.request(`/api/public/business/warung-contoh-unclaimed`);
    const pubBody = await json(pub);
    expect(pub.status).toBe(200);
    expect(pubBody.data.claimStatus).toBe("unclaimed");

    // Claimant submits claim
    const claimant = await register("Pemilik", "pemilik@example.test", "WS Pemilik");
    const claimRes = await app.request(`/api/claims/business/warung-contoh-unclaimed`, {
      method: "POST",
      headers: { ...(await authed(claimant.token)), "content-type": "application/json" },
      body: JSON.stringify({
        requesterName: "Budi Pemilik",
        requesterRole: "Pemilik",
        requesterEmail: "pemilik@example.test",
        requesterPhone: "081234567890",
        proofMethod: "manual_review",
        proofNote: "Saya pemilik usaha dan dapat menunjukkan bukti operasional.",
        websiteAdminProof: "",
        declarationAccepted: true,
      }),
    });
    const claimBody = await json(claimRes);
    expect(claimRes.status).toBe(201);
    expect(claimBody.data.status).toBe("pending");

    // Second claimant cannot submit while another pending claim exists
    const other = await register("Orang Lain", "other-claim@example.test", "WS Lain");
    const claim2 = await app.request(`/api/claims/business/warung-contoh-unclaimed`, {
      method: "POST",
      headers: { ...(await authed(other.token)), "content-type": "application/json" },
      body: JSON.stringify({
        requesterName: "Orang Lain",
        requesterRole: "Staf",
        requesterEmail: "other-claim@example.test",
        requesterPhone: "081200000000",
        proofMethod: "manual_review",
        proofNote: "Saya ingin mencoba klaim profil ini.",
        websiteAdminProof: "",
        declarationAccepted: true,
      }),
    });
    expect(claim2.status).toBe(409);

    // Non-admin cannot review claims
    const forbiddenReview = await app.request(`/api/admin/claims/${claimBody.data.id}/review`, {
      method: "POST",
      headers: { ...(await authed(other.token)), "content-type": "application/json" },
      body: JSON.stringify({ action: "approve", note: "coba" }),
    });
    expect(forbiddenReview.status).toBe(403);

    // Admin approves
    const reviewRes = await app.request(`/api/admin/claims/${claimBody.data.id}/review`, {
      method: "POST",
      headers: { ...(await authed(admin.token)), "content-type": "application/json" },
      body: JSON.stringify({ action: "approve", note: "Bukti cukup." }),
    });
    const reviewBody = await json(reviewRes);
    expect(reviewRes.status).toBe(200);
    expect(reviewBody.data.status).toBe("approved");

    // Second approve attempt on same claim is rejected
    const reviewAgain = await app.request(`/api/admin/claims/${claimBody.data.id}/review`, {
      method: "POST",
      headers: { ...(await authed(admin.token)), "content-type": "application/json" },
      body: JSON.stringify({ action: "approve", note: "lagi" }),
    });
    expect(reviewAgain.status).toBe(409);

    // Profile now claimed and claimant has workspace access only to that workspace
    const claimedPub = await app.request(`/api/public/business/warung-contoh-unclaimed`);
    const claimedPubBody = await json(claimedPub);
    expect(claimedPubBody.data.claimStatus).toBe("claimed");

    const member = await pool.query(`SELECT role FROM workspace_memberships WHERE workspace_id=$1 AND user_id=$2`, [wsId, claimant.body.data.user.id]);
    expect(member.rows[0]?.role).toBe("owner");
    const otherMember = await pool.query(`SELECT role FROM workspace_memberships WHERE workspace_id=$1 AND user_id=$2`, [wsId, other.body.data.user.id]);
    expect(otherMember.rowCount).toBe(0);

    // Claimed profile should not be overwritten by import-like update logic (simulate): ensure claim_status still claimed
    const bpAfter = await pool.query(`SELECT claim_status FROM business_profiles WHERE id=$1`, [profileId]);
    expect(bpAfter.rows[0].claim_status).toBe("claimed");

    // Hidden profile disappears from public/sitemap
    await pool.query(`UPDATE business_profiles SET directory_hidden_at=now(), is_published=false WHERE id=$1`, [profileId]);
    const hiddenPub = await app.request(`/api/public/business/warung-contoh-unclaimed`);
    expect(hiddenPub.status).toBe(404);
    const sitemap = await app.request(`/api/public/sitemap-businesses`);
    const sitemapBody = await json(sitemap);
    expect(sitemapBody.data.find((x: any) => x.slug === "warung-contoh-unclaimed")).toBeFalsy();
  });

  it("rejects claim without granting access and revocation removes granted access", async () => {
    const admin = await register("Admin2", "admin2-claim@example.test", "Admin2 WS");
    await pool.query(`UPDATE users SET is_platform_admin=true WHERE email=$1`, ["admin2-claim@example.test"]);

    const ws = await pool.query(`INSERT INTO workspaces (name, plan_id, created_by, is_system, system_kind) VALUES ('[Imported] Toko Cabut','free',NULL,true,'imported_unclaimed_profile') RETURNING id`);
    const wsId = ws.rows[0].id as string;
    await pool.query(`INSERT INTO business_profiles (workspace_id,name,slug,description,category,location,is_published,verification_badge,claim_status,source_kind) VALUES ($1,'Toko Cabut','toko-cabut','Desc','Retail & Toko','Jakarta',true,'self_declared','unclaimed','imported_public')`, [wsId]);

    const claimant = await register("Calon", "calon-cabut@example.test", "WS Calon");
    // reject flow
    const claimRes = await app.request(`/api/claims/business/toko-cabut`, { method:"POST", headers:{...(await authed(claimant.token)), "content-type":"application/json"}, body: JSON.stringify({ requesterName:"Calon", requesterRole:"Pemilik", requesterEmail:"calon-cabut@example.test", requesterPhone:"081234567891", proofMethod:"manual_review", proofNote:"Saya pemilik toko cabut ini.", websiteAdminProof:"", declarationAccepted:true }) });
    const claimBody = await json(claimRes);
    expect(claimRes.status).toBe(201);
    const rejectRes = await app.request(`/api/admin/claims/${claimBody.data.id}/review`, { method:"POST", headers:{...(await authed(admin.token)), "content-type":"application/json"}, body: JSON.stringify({ action:"reject", note:"Bukti kurang." }) });
    expect(rejectRes.status).toBe(200);
    const memberAfterReject = await pool.query(`SELECT 1 FROM workspace_memberships WHERE workspace_id=$1 AND user_id=$2`, [wsId, claimant.body.data.user.id]);
    expect(memberAfterReject.rowCount).toBe(0);

    // new claim then approve then revoke
    const claimRes2 = await app.request(`/api/claims/business/toko-cabut`, { method:"POST", headers:{...(await authed(claimant.token)), "content-type":"application/json"}, body: JSON.stringify({ requesterName:"Calon", requesterRole:"Pemilik", requesterEmail:"calon-cabut@example.test", requesterPhone:"081234567891", proofMethod:"manual_review", proofNote:"Saya pemilik toko cabut ini (bukti lengkap).", websiteAdminProof:"", declarationAccepted:true }) });
    const claim2 = await json(claimRes2);
    expect(claimRes2.status).toBe(201);
    const approveRes = await app.request(`/api/admin/claims/${claim2.data.id}/review`, { method:"POST", headers:{...(await authed(admin.token)), "content-type":"application/json"}, body: JSON.stringify({ action:"approve", note:"ok" }) });
    expect(approveRes.status).toBe(200);
    const memberAfterApprove = await pool.query(`SELECT role FROM workspace_memberships WHERE workspace_id=$1 AND user_id=$2`, [wsId, claimant.body.data.user.id]);
    expect(memberAfterApprove.rows[0]?.role).toBe("owner");

    const revokeRes = await app.request(`/api/admin/claims/${claim2.data.id}/review`, { method:"POST", headers:{...(await authed(admin.token)), "content-type":"application/json"}, body: JSON.stringify({ action:"revoke", note:"Sengketa kepemilikan." }) });
    expect(revokeRes.status).toBe(200);
    const memberAfterRevoke = await pool.query(`SELECT 1 FROM workspace_memberships WHERE workspace_id=$1 AND user_id=$2`, [wsId, claimant.body.data.user.id]);
    expect(memberAfterRevoke.rowCount).toBe(0);
    const profileAfter = await pool.query(`SELECT claim_status, is_published, directory_hidden_at FROM business_profiles WHERE workspace_id=$1`, [wsId]);
    expect(profileAfter.rows[0].claim_status).toBe("unclaimed");
    expect(profileAfter.rows[0].is_published).toBe(false);
    expect(profileAfter.rows[0].directory_hidden_at).not.toBeNull();
    // Revoked profile must not be public until reviewed.
    const publicAfterRevoke = await app.request(`/api/public/business/toko-cabut`);
    expect(publicAfterRevoke.status).toBe(404);
  });

  it("blocks approval when workspace already has memberships and never touches pre-existing access", async () => {
    const admin = await register("Admin3", "admin3-claim@example.test", "Admin3 WS");
    await pool.query(`UPDATE users SET is_platform_admin=true WHERE email=$1`, ["admin3-claim@example.test"]);

    const ws = await pool.query(`INSERT INTO workspaces (name, plan_id, created_by, is_system, system_kind) VALUES ('[Imported] Toko Multi','free',NULL,true,'imported_unclaimed_profile') RETURNING id`);
    const wsId = ws.rows[0].id as string;
    await pool.query(`INSERT INTO business_profiles (workspace_id,name,slug,description,category,location,is_published,verification_badge,claim_status,source_kind) VALUES ($1,'Toko Multi','toko-multi','Desc','Retail & Toko','Bandung',true,'self_declared','unclaimed','imported_public')`, [wsId]);

    // pre-existing member that must NOT be removed or upgraded by claim approval
    const existing = await register("Existing Member", "existing-member@example.test", "WS Existing");
    await pool.query(`INSERT INTO workspace_memberships (workspace_id,user_id,role) VALUES ($1,$2,'member')`, [wsId, existing.body.data.user.id]);

    const claimant = await register("Claimant Multi", "claimant-multi@example.test", "WS Claimant");
    const claimRes = await app.request(`/api/claims/business/toko-multi`, { method:"POST", headers:{...(await authed(claimant.token)), "content-type":"application/json"}, body: JSON.stringify({ requesterName:"Claimant Multi", requesterRole:"Pemilik", requesterEmail:"claimant-multi@example.test", requesterPhone:"081234567892", proofMethod:"manual_review", proofNote:"Saya pemilik toko multi ini.", websiteAdminProof:"", declarationAccepted:true }) });
    const claim = await json(claimRes);
    expect(claimRes.status).toBe(201);

    const approveRes = await app.request(`/api/admin/claims/${claim.data.id}/review`, { method:"POST", headers:{...(await authed(admin.token)), "content-type":"application/json"}, body: JSON.stringify({ action:"approve", note:"ok" }) });
    expect(approveRes.status).toBe(409);
    const approveBody = await json(approveRes);
    expect(String(approveBody.error.message)).toMatch(/membership/i);

    // no access granted to claimant; existing member untouched
    const claimantMember = await pool.query(`SELECT 1 FROM workspace_memberships WHERE workspace_id=$1 AND user_id=$2`, [wsId, claimant.body.data.user.id]);
    expect(claimantMember.rowCount).toBe(0);
    const existingMember = await pool.query(`SELECT role FROM workspace_memberships WHERE workspace_id=$1 AND user_id=$2`, [wsId, existing.body.data.user.id]);
    expect(existingMember.rows[0]?.role).toBe("member");
    const profileAfter = await pool.query(`SELECT claim_status FROM business_profiles WHERE id=$1`, [(await pool.query(`SELECT id FROM business_profiles WHERE slug='toko-multi'`)).rows[0].id]);
    expect(profileAfter.rows[0].claim_status).toBe("unclaimed");
  });

  it("prevents dual approval/access: DB unique pending-per-profile and profile-claimed guard block races", async () => {
    const admin = await register("Admin4", "admin4-claim@example.test", "Admin4 WS");
    await pool.query(`UPDATE users SET is_platform_admin=true WHERE email=$1`, ["admin4-claim@example.test"]);

    const ws = await pool.query(`INSERT INTO workspaces (name, plan_id, created_by, is_system, system_kind) VALUES ('[Imported] Toko Race','free',NULL,true,'imported_unclaimed_profile') RETURNING id`);
    const wsId = ws.rows[0].id as string;
    const bp = await pool.query(`INSERT INTO business_profiles (workspace_id,name,slug,description,category,location,is_published,verification_badge,claim_status,source_kind) VALUES ($1,'Toko Race','toko-race','Desc','Retail & Toko','Jakarta',true,'self_declared','unclaimed','imported_public') RETURNING id`, [wsId]);
    const profileId = bp.rows[0].id as string;

    const c1 = await register("Claimer 1", "claimer1-race@example.test", "WS C1");
    const c2 = await register("Claimer 2", "claimer2-race@example.test", "WS C2");
    const claim1 = await app.request(`/api/claims/business/toko-race`, { method:"POST", headers:{...(await authed(c1.token)), "content-type":"application/json", "x-forwarded-for":"203.0.113.99"}, body: JSON.stringify({ requesterName:"Claimer 1", requesterRole:"Pemilik", requesterEmail:"claimer1-race@example.test", requesterPhone:"081200000001", proofMethod:"manual_review", proofNote:"Saya pemilik toko race ini.", websiteAdminProof:"", declarationAccepted:true }) });
    const claim1Body = await json(claim1);
    expect(claim1.status).toBe(201);

    // DB-level guard: only one pending claim per profile while pending exists.
    await expect(pool.query(`INSERT INTO business_claim_requests (business_profile_id,workspace_id,requester_user_id,status,requester_name,requester_role,requester_email,requester_phone,proof_method,proof_note,website_admin_proof) VALUES ($1,$2,$3,'pending','Claimer 2','Pemilik','claimer2-race@example.test','081200000002','manual_review','race','')`, [profileId, wsId, c2.body.data.user.id])).rejects.toThrow();

    // Approve first claim.
    const approve1 = await app.request(`/api/admin/claims/${claim1Body.data.id}/review`, { method:"POST", headers:{...(await authed(admin.token)), "content-type":"application/json"}, body: JSON.stringify({ action:"approve", note:"ok" }) });
    expect(approve1.status).toBe(200);

    // A stale pending claim (legacy race simulation) cannot be approved after profile already claimed.
    const stale = await pool.query(`INSERT INTO business_claim_requests (business_profile_id,workspace_id,requester_user_id,status,requester_name,requester_role,requester_email,requester_phone,proof_method,proof_note,website_admin_proof) VALUES ($1,$2,$3,'pending','Claimer 2','Pemilik','claimer2-race@example.test','081200000002','manual_review','race','') RETURNING id`, [profileId, wsId, c2.body.data.user.id]);
    // stale insert may succeed only if no pending unique index applies; if it fails, the DB guard is even stronger.
    const staleId = stale.rows[0]?.id;
    if (staleId) {
      const approve2 = await app.request(`/api/admin/claims/${staleId}/review`, { method:"POST", headers:{...(await authed(admin.token)), "content-type":"application/json"}, body: JSON.stringify({ action:"approve", note:"coba" }) });
      expect(approve2.status).toBe(409);
    }

    const members = await pool.query(`SELECT user_id, role FROM workspace_memberships WHERE workspace_id=$1`, [wsId]);
    expect(members.rowCount).toBe(1);
    expect(members.rows[0].user_id).toBe(c1.body.data.user.id);
    expect(members.rows[0].role).toBe("owner");
  });

  it("handles concurrent approve requests: only one succeeds and only one owner membership is granted", async () => {
    const admin = await register("Admin5", "admin5-claim@example.test", "Admin5 WS");
    await pool.query(`UPDATE users SET is_platform_admin=true WHERE email=$1`, ["admin5-claim@example.test"]);

    const ws = await pool.query(`INSERT INTO workspaces (name, plan_id, created_by, is_system, system_kind) VALUES ('[Imported] Toko Concurrent','free',NULL,true,'imported_unclaimed_profile') RETURNING id`);
    const wsId = ws.rows[0].id as string;
    await pool.query(`INSERT INTO business_profiles (workspace_id,name,slug,description,category,location,is_published,verification_badge,claim_status,source_kind) VALUES ($1,'Toko Concurrent','toko-concurrent','Desc','Retail & Toko','Jakarta',true,'self_declared','unclaimed','imported_public')`, [wsId]);

    const claimant = await register("Claimer Concurrent", "claimer-concurrent@example.test", "WS CC");
    const claimRes = await app.request(`/api/claims/business/toko-concurrent`, { method:"POST", headers:{...(await authed(claimant.token)), "content-type":"application/json", "x-forwarded-for":"203.0.113.88"}, body: JSON.stringify({ requesterName:"Claimer Concurrent", requesterRole:"Pemilik", requesterEmail:"claimer-concurrent@example.test", requesterPhone:"081200000099", proofMethod:"manual_review", proofNote:"Saya pemilik toko concurrent ini.", websiteAdminProof:"", declarationAccepted:true }) });
    const claimBody = await json(claimRes);
    expect(claimRes.status).toBe(201);

    const req = async () => app.request(`/api/admin/claims/${claimBody.data.id}/review`, { method:"POST", headers:{...(await authed(admin.token)), "content-type":"application/json"}, body: JSON.stringify({ action:"approve", note:"ok" }) });
    const [r1, r2] = await Promise.all([req(), req()]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const members = await pool.query(`SELECT user_id, role FROM workspace_memberships WHERE workspace_id=$1`, [wsId]);
    expect(members.rowCount).toBe(1);
    expect(members.rows[0].user_id).toBe(claimant.body.data.user.id);
    expect(members.rows[0].role).toBe("owner");
    const claimRow = await pool.query(`SELECT status FROM business_claim_requests WHERE id=$1`, [claimBody.data.id]);
    expect(claimRow.rows[0].status).toBe("approved");
  });

  it("import script does not swap fields across records sharing same website (initial + rerun + claimed untouched)", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tu-import-"));
    const datasetPath = path.join(tmp, "dataset.json");
    const makeItem = (n: number, extra: Record<string, any> = {}) => ({
      name: `Usaha ${n}`,
      slug: `usaha-${n}`,
      category: `Kategori ${n}`,
      tagline: `Tagline ${n}`,
      description: `Deskripsi usaha ${n} yang unik.`,
      location: `Kota ${n}`,
      province: `Provinsi ${n}`,
      regency: `Regency ${n}`,
      district: `District ${n}`,
      village: `Village ${n}`,
      address: `Jl. Alamat ${n} No.${n}`,
      google_maps_url: `https://maps.example.com/${n}`,
      opening_hours: `0${n}.00-1${n}.00`,
      phone: `021000000${n}`,
      whatsapp: `081200000${n}`,
      email: `usaha${n}@example.test`,
      website: "https://shared-website.example.com/",
      instagram: `https://instagram.com/usaha${n}`,
      facebook: `https://facebook.com/usaha${n}`,
      tiktok: `https://tiktok.com/@usaha${n}`,
      linkedin: `https://linkedin.com/company/usaha${n}`,
      threads: `https://threads.net/@usaha${n}`,
      sources: [
        { url: `https://shared-website.example.com/page-${n}`, checked_at: "2026-05-26", fields: ["name","address","phone","website"], note: `sumber ${n}` },
        { url: `https://shared-website.example.com/about-${n}`, checked_at: "2026-05-26", fields: ["description","opening_hours"], note: `sumber about ${n}` },
      ],
      ...extra,
    });
    const items = [makeItem(1), makeItem(2), makeItem(3, { website: "https://unique-website-3.example.com/" })];
    fs.writeFileSync(datasetPath, JSON.stringify({ generated_at: "2026-05-26", items }, null, 2));

    const runImport = () => {
      const r = spawnSync("bunx", ["tsx", path.resolve(__dirname, "../src/scripts/import-unclaimed-businesses.ts"), "--apply", "--file", datasetPath, "--database-url", TEST_DB!], {
        cwd: path.resolve(__dirname, ".."),
        env: { ...process.env, DATABASE_URL: TEST_DB! },
        encoding: "utf8",
        timeout: 120000,
      });
      return r;
    };

    const r1 = runImport();
    expect(r1.status, r1.stderr + r1.stdout).toBe(0);
    const out1 = JSON.parse(r1.stdout.trim() || "{}");
    expect(out1.failed).toBe(0);
    expect((out1.inserted + out1.updated)).toBe(3);

    const snapshot = async () => {
      const bp = await pool.query(`SELECT slug,name,tagline,description,category,location,province,regency,district,village,address,google_maps_url,opening_hours,phone,whatsapp,email,website,instagram,facebook,tiktok,linkedin,threads,claim_status,source_kind,is_published,directory_hidden_at,import_batch_id,last_imported_at IS NOT NULL as has_imported_at FROM business_profiles WHERE slug IN ('usaha-1','usaha-2','usaha-3') ORDER BY slug`);
      const src = await pool.query(`SELECT bp.slug, s.field_name, s.source_url, s.note FROM business_profile_sources s JOIN business_profiles bp ON bp.id=s.business_profile_id WHERE bp.slug IN ('usaha-1','usaha-2','usaha-3') ORDER BY bp.slug, s.field_name, s.source_url`);
      return { bp: bp.rows, src: src.rows };
    };
    const s1 = await snapshot();
    expect(s1.bp).toHaveLength(3);
    const bySlug = Object.fromEntries(s1.bp.map((r: any) => [r.slug, r]));
    for (const n of [1,2,3]) {
      const r = bySlug[`usaha-${n}`];
      expect(r.name).toBe(`Usaha ${n}`);
      expect(r.tagline).toBe(`Tagline ${n}`);
      expect(r.description).toBe(`Deskripsi usaha ${n} yang unik.`);
      expect(r.category).toBe(`Kategori ${n}`);
      expect(r.location).toBe(`Kota ${n}`);
      expect(r.province).toBe(`Provinsi ${n}`);
      expect(r.regency).toBe(`Regency ${n}`);
      expect(r.district).toBe(`District ${n}`);
      expect(r.village).toBe(`Village ${n}`);
      expect(r.address).toBe(`Jl. Alamat ${n} No.${n}`);
      expect(r.google_maps_url).toBe(`https://maps.example.com/${n}`);
      expect(r.opening_hours).toBe(`0${n}.00-1${n}.00`);
      expect(r.phone).toBe(`021000000${n}`);
      expect(r.whatsapp).toBe(`081200000${n}`);
      expect(r.email).toBe(`usaha${n}@example.test`);
      expect(r.website).toBe(n === 3 ? "https://unique-website-3.example.com/" : "https://shared-website.example.com/");
      expect(r.instagram).toBe(`https://instagram.com/usaha${n}`);
      expect(r.facebook).toBe(`https://facebook.com/usaha${n}`);
      expect(r.tiktok).toBe(`https://tiktok.com/@usaha${n}`);
      expect(r.linkedin).toBe(`https://linkedin.com/company/usaha${n}`);
      expect(r.threads).toBe(`https://threads.net/@usaha${n}`);
      expect(r.claim_status).toBe("unclaimed");
      expect(r.source_kind).toBe("imported_public");
      expect(r.is_published).toBe(true);
      expect(r.directory_hidden_at).toBeNull();
      expect(r.import_batch_id).toBe("dataset.json");
      expect(r.has_imported_at).toBe(true);
    }
    // sources belong to correct profile (not swapped)
    const srcBySlug: Record<string, any[]> = {};
    for (const row of s1.src) { (srcBySlug[row.slug] ||= []).push(row); }
    expect(srcBySlug["usaha-1"].some((x:any)=>x.source_url.includes("page-1"))).toBe(true);
    expect(srcBySlug["usaha-1"].some((x:any)=>x.source_url.includes("page-2"))).toBe(false);
    expect(srcBySlug["usaha-2"].some((x:any)=>x.source_url.includes("page-2"))).toBe(true);
    expect(srcBySlug["usaha-2"].some((x:any)=>x.source_url.includes("page-1"))).toBe(false);

    // rerun: must not swap/corrupt
    const r2 = runImport();
    expect(r2.status, r2.stderr + r2.stdout).toBe(0);
    const out2 = JSON.parse(r2.stdout.trim() || "{}");
    expect(out2.failed).toBe(0);
    expect(out2.skipped_claimed).toBe(0);
    const s2 = await snapshot();
    expect(s2.bp).toEqual(s1.bp);
    expect(s2.src).toEqual(s1.src);

    // claimed profile must not be overwritten
    await pool.query(`UPDATE business_profiles SET claim_status='claimed', claimed_at=now(), name='SHOULD NOT CHANGE' WHERE slug='usaha-1'`);
    const r3 = runImport();
    expect(r3.status, r3.stderr + r3.stdout).toBe(0);
    const out3 = JSON.parse(r3.stdout.trim() || "{}");
    expect(out3.skipped_claimed).toBe(1);
    const after = await pool.query(`SELECT name, claim_status FROM business_profiles WHERE slug='usaha-1'`);
    expect(after.rows[0].name).toBe('SHOULD NOT CHANGE');
    expect(after.rows[0].claim_status).toBe('claimed');
  });
});

