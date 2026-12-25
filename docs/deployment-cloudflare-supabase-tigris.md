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
- RLS: `002_rls.cjs` contains baseline RLS policies for Supabase model (`app.current_user_id` / `app.current_workspace_id` GUC + service_role policy). Auth context mapping for Supabase JWT claims should be finalized against the chosen connection mode (Data API / direct SQL with JWT claims). See "RLS enforcement" below.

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
- **Database RLS:** migration `002_rls.cjs` enables RLS and defines policies based on Postgres GUCs (`app.current_user_id`, `app.current_workspace_id`) and a `service_role` bypass policy. These policies are effective when requests run under a non-bypass DB role and set GUCs per transaction (or when using Supabase Data API with JWT claims mapped to policies).
- **Privileged server role:** API currently uses a pooled Postgres connection (`DATABASE_URL`) for transactions/SQL; this is typically a privileged/server DB role. Therefore RLS is defense-in-depth unless you run app queries as a restricted role and set request claims/GUCs. For strict RLS enforcement, use Supabase Data API/PostgREST with end-user JWT for eligible operations, or set `SET LOCAL` GUCs from verified JWT claims per transaction on a restricted role.
- **What remains:** wire request-scoped GUC/JWT claim propagation for direct SQL paths if you require DB-level RLS enforcement on the pooled connection (manual/config decision).

## Storage model

- **Public assets:** business logos/covers (`isPublic=true`) may have public URL.
- **Private documents:** verification documents stored with private key only (`file_url` null). Downloads require authorized API call and return short-lived signed URL (default 300s).
- **Never expose** Tigris/Supabase service-role secrets to browser.
- Signed URL limitation: URL grants time-limited access to holder; keep TTL short, authorize before minting, audit issuance, and revoke by deleting object/access path when needed.
- CORS/cleanup/retention: configure bucket CORS for allowed origins only; add lifecycle/retention policy for expired verification docs per legal policy (manual).

## Cloudflare runtime notes

- `nodejs_compat` enabled for API worker (pg/crypto dependencies). Validate with Wrangler local runtime.
- Hono `authMiddleware` is scoped to `/api/auth/*`, `/api/workspaces/*`, and `/api/admin/*`, with a 30s bounded in-memory SHA-256 token cache (disabled in `test` mode).
- Database migrations in `apps/api/migrations/` include `001`–`004` (`004_perf_indexes.cjs` adds query performance indexes).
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
