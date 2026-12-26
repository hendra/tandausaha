# Deployment / Migration Notes (Supabase + Tigris + Cloudflare)

Status: code-level migration implemented in-repo. No external resources created, no secrets provisioned, no deploy performed.

## Database environments (required)

Both dev and prod use **Supabase PostgreSQL**.

1. **Local development and automated tests (default = local Supabase stack)**
   - Run local Supabase via Supabase CLI (`supabase start`). This provides local Supabase Auth + local Supabase Postgres (default DB port `54322`) and local API URL (`http://127.0.0.1:54321`).
   - Use a dedicated, separate test database (`TEST_DATABASE_URL`, e.g. `tandausaha_test`). Integration tests reset schema in that DB.
   - Local dev/tests must **never** connect to production by default. `.env.example` defaults point to local Supabase stack only.
   - Do **not** start the plain Docker Compose Postgres (`docker-compose.yml`, port `5432`) at the same time as a conflicting local DB setup; prefer Supabase CLI ports for Supabase dev. If you use plain Docker Postgres for isolated DB-only tests, point envs explicitly and keep it separate.
   - Reproducible setup: `supabase start` -> set `.env` from local Supabase output -> `bun run db:migrate` -> `bun run db:seed` (dev DB) and `TEST_DATABASE_URL=... bun run --filter '*' test`.

2. **Production**
   - Supabase hosted PostgreSQL.
   - Cloudflare Workers-compatible connection strategy (pooled Supabase connection / Hyperdrive; `nodejs_compat`).
   - Apply the same version-controlled migrations (`apps/api/migrations/`). **Do not apply migrations to production without explicit authorization.**
   - Keep production credentials only in secret manager/Cloudflare secrets, never in local defaults/committed files/logs/test output.

**Consistency:** same schema/constraints/transactions/tenant-authorization logic across environments. Use local Supabase stack for real Supabase Auth/RLS behavior; do not treat plain-Postgres mock-adapter tests as proof of real Supabase Auth/RLS.

## Authentication in local development (required)

- **Supabase Auth remains the target provider.** Plain local PostgreSQL does **not** include Supabase Auth or its `auth` schema/functions.
- For **real Supabase Auth + RLS integration** testing, use a **local Supabase stack** (Supabase CLI / Supabase local Docker). This is separate from the plain Postgres in `docker-compose.yml`.
- For other local development, a clearly separated test adapter may be used (the API test suite injects a token verifier). **Mock-auth adapter tests are not proof that real Supabase Auth or Supabase RLS works.**
- **Avoid port conflicts:** do not start competing DB services on the same port. If using local Supabase, either stop the project's plain Postgres container or run Supabase on its own ports and point the relevant env vars to it. Document which suite uses which env:
  - `bun run --filter '*' test` with `TEST_DATABASE_URL` -> plain local Docker Postgres test DB (auth adapter injected, no real Supabase).
  - Real Supabase Auth/RLS smoke tests -> local Supabase stack + Supabase env vars (manual / separate suite; requires Supabase CLI).
- Never put production Supabase credentials in local defaults, committed files, logs, or test output.

## Target infrastructure

- **Database:** Supabase PostgreSQL (source of truth). Use Supabase Data API for simple reads where appropriate; use pooled Postgres connection/Hyperdrive for transactions and existing SQL (`pg` driver + `nodejs_compat`).
- **Auth:** Supabase Auth (email/password, email verification, password reset, session refresh via Supabase SDK). API verifies Supabase access tokens (Bearer).
- **Storage:** Tigris (S3-compatible) via `@aws-sdk/client-s3` + presigner. Local fallback: `STORAGE_DRIVER=local` or `local-s3` (MinIO/S3-compatible).
- **Web:** Astro SSR on Cloudflare Workers (`@astrojs/cloudflare` adapter).
- **API:** Hono on Cloudflare Workers (`apps/api/src/worker.ts`).
- **Dashboard:** React/Vite static build hosted on Cloudflare (Pages/static hosting).

## Required external resources (manual)

### Supabase
- Create Supabase project (Postgres + Auth enabled).
- Configure Auth redirect URLs: `http://localhost:5173/verifikasi-email`, `http://localhost:5173/reset-password`, production dashboard URLs.
- Enable email confirmations as desired; configure SMTP/provider in Supabase Auth.
- Apply SQL migrations in `apps/api/migrations/` (includes `003_supabase_auth` for `supabase_user_id` link).
- Secrets/config: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only), `DATABASE_URL` (pooled connection; prefer Supabase pooler/Hyperdrive-compatible string), `DATABASE_SSL=true` in production.
- RLS: `002_rls.cjs` enables RLS and creates defense-in-depth policies (`service_role` full access; `authenticated` membership-based via `auth.uid()`; `anon` read for published business profiles/catalog). `009_*` adds RLS for claim/source tables. **Important:** the app's workspace_memberships/user references use local `users.id` (shadow user), while policies compare to `auth.uid()` (Supabase Auth UID) — so these authenticated policies are not a working end-user PostgREST access path for the current app identity model. They fail closed for mismatched IDs. Primary enforcement remains server-side API authorization on a privileged DB connection. See "RLS enforcement" below.

### Tigris
- Create Tigris bucket (private by default). Configure CORS for dashboard origin if browser-direct uploads are added later (current uploads go through API).
- Secrets/config: `TIGRIS_ENDPOINT`, `TIGRIS_REGION`, `TIGRIS_BUCKET`, `TIGRIS_ACCESS_KEY_ID`, `TIGRIS_SECRET_ACCESS_KEY` (server only). Optional `TIGRIS_PUBLIC_BASE_URL` for public assets.
- Keep verification documents private; only signed URLs returned by authorized API endpoints.

### Cloudflare
- Workers for `apps/api` and `apps/web` (Wrangler configs included). Dashboard as static hosting (Pages).
- Set secrets via `wrangler secret put` (never in client bundle): Supabase service role key, DB URL/Hyperdrive, Tigris keys, webhook secrets.
- Hyperdrive recommended for Postgres pooling/latency from Workers.

## Auth migration strategy (existing users/data)

- **Do not discard data.** Existing workspace/membership/business/invoice data remains keyed by local `users.id`.
- New migration adds `users.supabase_user_id` (UUID, unique, nullable) and makes `password_hash` nullable.
- On first authenticated Supabase request, API middleware links local user by `supabase_user_id` or by matching email (safe link), or creates a shadow local user. Workspace bootstrap endpoint creates default workspace only when user has none.
- **Existing password hashes cannot be imported into Supabase Auth.** Safe options:
  1. Preferred: invite/reset flow - users sign in via Supabase password reset / magic link / new password; email match links to existing local user and preserves memberships.
  2. Admin-managed re-provisioning for small user sets.
  3. Fresh environment: create users in Supabase Auth, then run bootstrap.
- Local/dev test mode: integration tests inject a Supabase token verifier (no external Supabase needed).

## RLS enforcement (explicit)

- **Application-layer authorization (always on):** API middleware verifies Supabase access token, resolves local user, and enforces workspace membership/role checks on every workspace route. This is the primary enforcement in the current runtime.
- **Database RLS (after 011):** `011_harden_rls_identity_and_grants.cjs` adds identity-mapping helpers (`current_app_user_id()`, `is_workspace_member()`, `has_workspace_role()`, `is_platform_admin()`, `is_workspace_public()`) as `SECURITY DEFINER STABLE` with fixed `search_path=public,pg_temp`, and recreates policies to map `auth.uid()` (Supabase Auth UID) to local `users.id` via `users.supabase_user_id`. This fixes the previous auth.uid()/local-id mismatch for PostgREST RLS policies.
- **Anon/public reads (after 011):** public profile read requires `is_published=true AND directory_hidden_at IS NULL AND claim_status IN ('unclaimed','claimed') AND workspace active (not deleted/suspended)`. Catalog public read requires active item + publicly visible profile. This is stricter than the old anon policy.
- **Sensitive tables (after 011):** `users`, `sessions`, `email_verification_tokens`, `password_reset_tokens`, `webhook_events` have RLS enabled, service_role-only policy, and anon/authenticated table privileges revoked. Default deny for client roles.
- **Privileged server role:** API still uses a pooled Postgres connection (`DATABASE_URL`) for SQL and enforces authZ in code; this remains the primary application boundary. RLS is defense-in-depth for Data API/PostgREST exposure.
- **Remaining before production confidence:** run/record real Supabase staging/project JWT + PostgREST/Data API tests in an isolated Supabase project (local evidence below), review Supabase table grants in the target project, and confirm no direct client Data API exposure relies on assumptions not tested.

## Storage model

- **Public assets:** business logos/covers (`isPublic=true`) may have public URL.
- **Private documents:** verification documents stored with private key only (`file_url` null). Downloads require authorized API call and return short-lived signed URL (default 300s).
- **Never expose** Tigris/Supabase service-role secrets to browser.
- Signed URL limitation: URL grants time-limited access to holder; keep TTL short, authorize before minting, audit issuance, and revoke by deleting object/access path when needed.
- CORS/cleanup/retention: configure bucket CORS for allowed origins only; add lifecycle/retention policy for expired verification docs per legal policy (manual).

## Cloudflare runtime notes

- `nodejs_compat` enabled for API worker (pg/crypto dependencies). Validate with Wrangler local runtime.
- Hono `authMiddleware` is scoped to `/api/auth/*`, `/api/workspaces/*`, and `/api/admin/*`, with a 30s bounded in-memory SHA-256 token cache (disabled in `test` mode).
- Database migrations in `apps/api/migrations/` are the schema source of truth (`001`–`010`, node-pg-migrate `.cjs`). Apply in order via the project runner; do not hand-edit or duplicate the same schema changes in a second runnable path.
- Astro uses official `@astrojs/cloudflare` adapter, `trailingSlash: "never"`, `compressHTML: true`, and `export const prerender = true` on static routes (`/`, `/harga`, `/privasi`, `/syarat`, `/robots.txt`). Trailing-slash 301 middleware remains in app code (query preserved). Validate in actual Cloudflare runtime.
- Webhook signature verification uses Web Crypto-compatible HMAC in Node; confirm in Workers runtime.
- Invoice PDF generation uses `pdf-lib` directly in the browser (`apps/dashboard/src/lib/invoice-pdf.ts`, lazy-loaded) as well as server-side (`apps/api/src/lib/invoice-pdf.ts`); `pdf-lib` is pure JS and works in Workers.
- Image uploads in `apps/dashboard` are losslessly optimized/resized in the browser (`apps/dashboard/src/lib/image-optimize.ts`) before hitting the API's 5MB limit, avoiding native C++ image dependencies on Workers.

## Local reproducible setup (no external resources)

- `bun install --frozen-lockfile`
- `docker compose up -d postgres` (and optional minio if using local-s3)
- `cp .env.example .env` (keep STORAGE_DRIVER=local, set TEST_DATABASE_URL to dedicated DB)
- `bun run db:migrate`
- `TEST_DATABASE_URL=postgres://.../tandausaha_test bun run --filter '*' test`
- For Supabase Auth local dev: run Supabase local stack (Supabase CLI) and set VITE_SUPABASE_URL/VITE_SUPABASE_ANON_KEY/SUPABASE_URL keys; then dashboard uses Supabase SDK and API verifies tokens. (Supabase CLI not bundled in this repo.)

## Production migration runbook (Supabase PostgreSQL, first deploy)

### Source of truth / what to apply
- **Source of truth:** `apps/api/migrations/001_init.cjs` ... `012_lockdown_postgrest_surface.cjs` (node-pg-migrate). Runner: `apps/api/src/db/migrate.ts` (`bun run --filter @tandausaha/api db:migrate`).
- **Migration 011 (forward-only, new):** `011_harden_rls_identity_and_grants.cjs` hardens RLS identity mapping (`auth.uid()`/Supabase Auth UID <-> local `users.id` via SECURITY DEFINER helpers), tightens anon/public profile+catalog policies (no hidden/suspended/deleted workspace leak), enables RLS + default deny on sensitive tables (`users`, `sessions`, `email_verification_tokens`, `password_reset_tokens`, `webhook_events`), and revokes direct anon/authenticated table privileges on sensitive app tables. Existing migrations 001-010 remain unchanged.
- **Migration 012 (forward-only, new):** `012_lockdown_postgrest_surface.cjs` locks down PostgREST/Data API surface on app tables: drops authenticated policies (app does not use direct Data API reads/writes; backend API uses privileged DB connection), revokes anon/authenticated table+sequence privileges on known app tables only (not every public-schema extension object), and grants anon only column-limited SELECT on public-safe `business_profiles`/`catalog_items` columns. 011 source was also corrected before production deploy for the same scope/column issue; 012 ensures DBs that already applied old 011 get the fix.
- **Review SQL bundle (alternative only):** `docs/supabase-production-migration-review.sql` is generated deterministically from the same migrations for review/SQL Editor. Do **not** run it and also run the runner on the same DB. If you apply SQL manually, you must ensure `pgmigrations` tracking rows exist (the bundle includes them) so the runner will not re-apply.

### Assumptions
- Target is a **fresh/empty Supabase production project database** (no existing TandaUsaha app tables/data). If production already has app schema/data, STOP and do a migration-status audit first (do not blindly apply).
- Supabase provides `auth` schema/functions (`auth.uid()`), roles (`authenticated`, `anon`, `service_role`), and extensions capability.
- Migration 010 updates/inserts only 3 specific slugs (`inasoft-technology-indonesia`, `jadwaloka`, `servisac`) when present/missing in that specific form; on an empty DB it has no harmful effect.

### Prerequisites (manual, before any DB change)
1. Supabase production project created; Auth enabled; Postgres access available.
2. **Backup/snapshot/point-in-time recovery** confirmed for the target project (Supabase backup/PITR per plan). Do not proceed without a recovery path.
3. Confirm target is production project intended for TandaUsaha (project ref/name in Supabase dashboard) — never use local `.env` default.
4. Secrets in secret manager / Cloudflare secrets only (no secrets in git/logs/chat): `DATABASE_URL` (pooled/Hyperdrive-compatible as chosen), `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, etc.
5. Decide connection mode for migrations: direct Postgres connection string for migration runner (recommended for node-pg-migrate). Keep it out of shell history where possible.
6. **TLS (required for production):** set `DATABASE_SSL=true`. The app verifies TLS certificates by default (`rejectUnauthorized=true`). If your Supabase/Postgres endpoint requires a custom CA, provide `DATABASE_SSL_CA_FILE=/path/to/ca.pem` (preferred) or `DATABASE_SSL_CA` (PEM content). Do **not** disable certificate verification.

### Preflight (no secrets printed)
Run against the target DB only after explicit confirmation of target:

```bash
# 1) Confirm target identity (prints DB name/user/host only; do not echo full URL)
DATABASE_URL="$DATABASE_URL" bunx tsx -e "const u=new URL(process.env.DATABASE_URL); console.log({host:u.hostname,db:u.pathname.slice(1),user:decodeURIComponent(u.username),ssl:u.searchParams.get('sslmode')||''});"

# 2) Check migration tracking table/status (empty DB => relation may not exist yet)
DATABASE_URL="$DATABASE_URL" bunx tsx -e "import pg from 'pg'; const c=new pg.Client({connectionString:process.env.DATABASE_URL,ssl: process.env.DATABASE_SSL==='true' ? { rejectUnauthorized: true } : undefined}); await c.connect(); const r=await c.query(\"select to_regclass('public.pgmigrations') as table\"); console.log(r.rows[0]); if(r.rows[0].table){ const m=await c.query('select name,run_on from pgmigrations order by run_on,id'); console.log(m.rows);} await c.end();"
```

Expected for fresh DB: `pgmigrations` is `null` (or empty). If it already has rows / app tables exist, STOP and reconcile (if DB is already on 001-010, run only pending migration(s) forward after review/backup).

### Apply (production, only after explicit approval)
```bash
# From repo root, using reviewed commit
bun install --frozen-lockfile
cd apps/api
DATABASE_URL="$DATABASE_URL" DATABASE_SSL=true bunx tsx --env-file=/dev/null src/db/migrate.ts up
```

Notes:
- Runner uses `node-pg-migrate` with `singleTransaction: true` (per migration runner behavior) and tracks applied migrations in `pgmigrations`.
- Do not run with local `.env` pointing to wrong DB. Pass `DATABASE_URL` explicitly.
- Do not run import/seed scripts as part of schema migration.

### Post-migration verification (SQL, read-only)
```sql
select name, run_on from pgmigrations order by run_on, id;
select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1;
select relname, relrowsecurity from pg_class where relname in ('users','workspaces','business_profiles','business_claim_requests','invoices','verification_requests') order by 1;
select tablename, policyname, roles, cmd from pg_policies where schemaname='public' order by 1,2;
```

Expected: 12 migration rows (`001_init`..`012_lockdown_postgrest_surface`), expected app tables present, RLS enabled on tenant+sensitive tables, no authenticated direct-access policies, anon only column-limited SELECT on business_profiles/catalog_items, no direct grants on sensitive tables.

### If migration fails
- node-pg-migrate runner is transactional per run setting; a failed migration should roll back that migration's transaction. Confirm actual state via `pgmigrations` and table checks before retry.
- Do **not** blindly rerun until cause is understood. Fix forward with a new migration when appropriate.
- If partial/corrupt state is suspected on fresh DB: restore from backup/snapshot or recreate empty Supabase DB/project DB state per Supabase support/tools; then rerun reviewed migrations.
- Do not manually "fix" by editing applied migration files.

### Separate post-schema process (do NOT run now as part of migration)
- **100 unclaimed business profiles import:** review dataset/provenance (`data/imports/unclaimed-businesses-2026-05-26.json`), run dry-run against target after explicit confirmation, then apply with importer (`apps/api/src/scripts/import-unclaimed-businesses.ts`). Keep claimed/moderated-row protections. Not part of schema migration.
- **Auth:** configure Supabase Auth redirect URLs/providers/SMTP; do not import password hashes into Supabase Auth.
- **Storage:** configure Tigris bucket/keys/CORS/retention.
- **Cloudflare:** set Worker secrets/bindings, Hyperdrive (if used), deploy after smoke checks.

### Remaining config / status (honest)
- Implemented in code: migration runner/files, Supabase JWT verification path, RLS policies (defense-in-depth), Tigris/local storage drivers, Workers entrypoints.
- **Not proven by this local run:** real Supabase production project, real Supabase Auth end-to-end against production, real PostgREST/RLS with Supabase JWT identity mapping, Tigris production bucket/CORS/retention, Cloudflare Worker secrets/bindings/Hyperdrive.
- **Known security caveat:** authenticated RLS policies compare `auth.uid()` to local `users.id` columns (identity model mismatch) => fail closed; not a usable PostgREST authZ path. Primary authZ is server-side API on privileged DB connection.
