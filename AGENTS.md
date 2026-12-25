# AGENTS.md

Instructions for AI coding agents working in the **TandaUsaha** monorepo.

## Overview

TandaUsaha is a TypeScript Bun workspace monorepo for Indonesian business digital identity, public directory, digital invoicing, manual business verification, and WhatsApp/billing foundations.

- `apps/api`: Hono REST API (`src/worker.ts` for Cloudflare Workers, `src/index.ts` for local Node dev), PostgreSQL (`pg` + `node-pg-migrate`), Supabase Auth JWT verification, Tigris/S3 or local disk storage.
- `apps/web`: Astro 7 (`@astrojs/cloudflare` SSR + static prerendering for `/`, `/harga`, `/privasi`, `/syarat`, `/robots.txt`, `compressHTML: true`).
- `apps/dashboard`: React 19 + Vite 8 SPA (`wrangler.jsonc` Workers Static Assets), Supabase Auth SDK, browser-side invoice PDF (`pdf-lib`), browser-side lossless image optimization.
- `packages/shared`: Shared types, constants, money/slug utilities, and Zod validation schemas (`src/validation.ts`).
- `docs/`: Architecture, threat model, data handling, and deployment notes.

## Commands

Run commands from the repository root using Bun:

```bash
bun install --frozen-lockfile
bun run dev                 # Run api + web + dashboard
bun run typecheck           # Typecheck all packages (builds shared first)
bun run build               # Build shared, api, dashboard, web
bun run test                # Run all test suites

# Targeted checks
bun run --filter @tandausaha/api typecheck
bun run --filter @tandausaha/api build:worker
bun run --filter @tandausaha/dashboard typecheck && bun run --filter @tandausaha/dashboard build
bun run --filter @tandausaha/web typecheck && bun run --filter @tandausaha/web build

# Database (Postgres)
bun run db:migrate
bun run db:seed
```

## Key Conventions & Architecture

1. **Validation & Types**:
   - Keep shared input schemas in `packages/shared/src/validation.ts` and mirror constraints (type, format, length) in browser form inputs in `apps/dashboard`.
   - Rebuild `@tandausaha/shared` (`bun run --filter @tandausaha/shared build`) after modifying `packages/shared/` if downstream typechecks depend on `dist/`.
2. **Money & Numbers**:
   - Store and calculate IDR amounts as integer minor units (`*_minor`), never floating-point rupiah.
3. **Auth & Middleware (`apps/api`)**:
   - `authMiddleware` (`apps/api/src/middleware/auth.ts`) is scoped to `/api/auth/*`, `/api/workspaces/*`, and `/api/admin/*`.
   - Verified bearer tokens use a 30s bounded in-memory SHA-256 cache (`AUTH_CACHE_MAX = 500`), automatically bypassed when `NODE_ENV === "test"` or `hasSupabaseTokenVerifierOverride()` is active.
   - Workspace routes enforce membership and role via `requireWorkspaceMember(...)`.
4. **Media & PDFs (`apps/dashboard`)**:
   - Uploaded images (logo, cover, catalog photos) are optimized/resized losslessly in the browser (`apps/dashboard/src/lib/image-optimize.ts`) before `FormData` upload to stay within the 5MB API limit and avoid native server dependencies on Cloudflare Workers.
   - Invoice PDFs are generated client-side via lazy-loaded `apps/dashboard/src/lib/invoice-pdf.ts` (`pdf-lib`), with `apps/api/src/lib/invoice-pdf.ts` available as server fallback.
5. **Public Web (`apps/web`)**:
   - Static marketing/legal pages (`/`, `/harga`, `/privasi`, `/syarat`, `/robots.txt`) use `export const prerender = true`.
   - Public business emails/phones on `/[slug]` are bot-protected (masked/encoded and decoded on user interaction); external business website links use `rel="noopener dofollow"`.
   - Keep `trailingSlash: "never"` and the 301 trailing-slash middleware intact.

## Testing & Safety

- `apps/api/test/integration.db.test.ts` resets the target schema and **requires** a dedicated local test database (`TEST_DATABASE_URL`). Never point `TEST_DATABASE_URL` or `DATABASE_URL` at production.
- Unit tests (`app-health.test.ts`, `storage.test.ts`, `invoice-pdf.test.ts`, `webhook-signature.test.ts`) run without a database.
- Never commit secrets, `.env` files, or generated `dist-worker/` artifacts.

## Cloudflare Deployment

- **API (`tandausaha-api`)**: `cd apps/api && bunx wrangler deploy --config wrangler.toml` (secrets set via `wrangler secret put`).
- **Dashboard (`tandausaha-dashboard`)**: `cd apps/dashboard && bun run build && bunx wrangler deploy` (uses `apps/dashboard/wrangler.jsonc`).
- **Web (`tandausaha-web`)**: Do **not** add `wrangler.jsonc` inside `apps/web/` while `@astrojs/cloudflare` v15 is configured without `cloudflare.config.ts` (`astro build` errors if a Wrangler config exists without `cloudflare.config.ts`). Build with `bun run build` and deploy `.cloudflare/output/v1/workers/default/bundle/entry.mjs` + assets, or migrate to `cloudflare.config.ts` via `cf migrate`.
