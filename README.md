# TandaUsaha

**Identitas digital untuk usaha Anda.**

TandaUsaha adalah platform SaaS (monorepo TypeScript) untuk bisnis Indonesia: profil bisnis publik, direktori, invoice digital, verifikasi bisnis (review manual), dan fondasi komunikasi WhatsApp/langganan. Proyek ini adalah implementasi independen (tanpa aset/teks/kode milik layanan lain).

> Status: MVP lokal yang bisa dijalankan (vertical slices). Beberapa integrasi eksternal bersifat mock/boundary dan butuh kredensial/kemitraan untuk produksi.

## Fitur yang diimplementasikan

- **Fondasi multi-tenant**: akun pengguna, workspace, keanggotaan multi-workspace, peran `owner/admin/member`, pemilihan workspace aktif.
- **Profil bisnis publik**: edit profil, slug unik + reserved names, katalog produk/layanan, publish/unpublish, QR code siap cetak, halaman publik `/[slug]` (dengan link website `dofollow` & proteksi kontak email/telepon dari bot), direktori pencarian/filter/paginasi.
- **Media & form**: optimasi gambar lossless di browser sebelum upload (hapus metadata/EXIF, batas dimensi, WebP/PNG lossless) dan validasi form di browser (tipe, format, panjang) + validasi Zod di server.
- **Verifikasi bisnis**: permintaan verifikasi + upload dokumen privat, antrian review admin, approve/reject/revoke, audit log. Label transparan (self-declared / dokumen ditinjau TandaUsaha). **Bukan** persetujuan pemerintah/jaminan legal.
- **Invoice digital**: pelanggan, CRUD/duplicate/issue/void, nomor urut per workspace (atomik), item/diskon/pajak opsional, IDR integer minor units, status draft/issued/partially_paid/paid/overdue/void, pembayaran manual + audit trail, unduh PDF langsung di browser (`pdf-lib`, lazy-loaded) maupun endpoint API, tautan pelanggan aman (token hash, bisa dicabut). **Bukan** faktur pajak / tanda tangan elektronik.
- **WhatsApp**: click-to-WhatsApp link di profil publik (berbeda dari API resmi). Integrasi workspace + mock provider, inbox percakapan/pesan, webhook dengan verifikasi signature HMAC + idempotency.
- **Langganan/billing**: paket free/starter/growth (harga contoh placeholder), entitlement server-side, halaman pricing + billing dashboard, mock checkout (tanpa pembayaran nyata), event billing idempotent.
- **Admin platform**: area admin terpisah (flag `is_platform_admin`), review laporan & verifikasi, suspend/restore workspace, audit log.
- **Keamanan dasar**: validasi Zod + validasi form browser, verifikasi Supabase Auth Bearer JWT (dengan cache token SHA-256 30 detik), CSRF Origin check, rate limit endpoint sensitif, security headers, audit log, upload checks.

## Arsitektur

Monorepo Bun workspaces:

- `apps/web` - Astro 7 (`@astrojs/cloudflare` SSR + static prerendering untuk `/`, `/harga`, `/privasi`, `/syarat`, `/robots.txt`, `compressHTML: true`): marketing, direktori, halaman publik bisnis, invoice publik, halaman legal, sitemap/robots.
- `apps/dashboard` - React 19 + Vite 8 SPA: dashboard workspace & admin platform, generator PDF invoice di browser (`pdf-lib`), optimasi gambar lossless di browser.
- `apps/api` - Hono (Cloudflare Workers `src/worker.ts` + Node dev `src/index.ts`): REST API, verifikasi auth Supabase, otorisasi, upload, PDF, webhook.
- `packages/shared` - tipe/konstanta/validasi Zod/util uang & slug.
- `docs/` - roadmap, threat model, catatan verifikasi, panduan deployment.

DB: PostgreSQL (migrasi `node-pg-migrate`, termasuk `004_perf_indexes.cjs`). Storage: adapter lokal disk (`.data/uploads`) atau Tigris/S3-compatible (`STORAGE_DRIVER=tigris`). Auth: Supabase Auth SDK (dashboard) + verifikasi token di API (`supabase_user_id`).

## Prasyarat

- Bun 1.3+
- Node.js 22+ (runtime/tooling kompatibilitas)
- Supabase CLI + Docker (untuk local Supabase stack: Auth + Postgres dev/prod-parity)
- Docker (opsional: MailHog / utilitas lokal)

## Setup lokal cepat

1. Install dependency:

```bash
bun install --frozen-lockfile
```

2. Salin env:

```bash
cp .env.example .env
```

3. Jalankan local Supabase stack (Auth + Postgres dev) + MailHog (opsional):

```bash
supabase start
docker compose up -d mailhog   # opsional
```

> Isi `.env` dengan URL/key dari output `supabase start` (local). Jangan pakai kredensial production.

4. Jalankan migrasi & seed:

```bash
bun run db:migrate
bun run db:seed
```

5. Jalankan aplikasi (3 terminal) atau satu perintah:

```bash
bun run dev
# atau terpisah:
bun run dev:api
bun run dev:web
bun run dev:dashboard
```

URL lokal:

- Web (marketing/publik): http://localhost:4321
- Dashboard: http://localhost:5173
- API: http://localhost:3001
- MailHog: http://localhost:8025

## Akun demo (seed)

- Admin platform: `admin@tandausaha.local` / `Admin123!TandaUsaha` (atau sesuai `.env`)
- Owner workspace: `owner@demo.tandausaha.local` / `Demo123!TandaUsaha`
- Member workspace: `staff@demo.tandausaha.local` / `Demo123!TandaUsaha`

Akun demo ini hanya untuk pengembangan lokal.

## Perintah penting

```bash
bun run dev                 # jalankan api+web+dashboard
bun run build               # build semua package (shared dulu, lalu app)
bun run typecheck           # typecheck semua package
bun run test                # test semua package (termasuk integrasi DB)
bun run db:migrate          # migrasi up
bun run db:migrate:down     # migrasi down
bun run db:seed             # seed data demo
bun run db:reset            # reset schema public (HATI-HATI)
```

## Environment variables

Lihat `.env.example`. Jangan commit rahasia. Variabel penting:

- `DATABASE_URL` - koneksi Postgres.
- `SESSION_SECRET` - rahasia sesi (ganti di production).
- `SMTP_*` - email lokal/real.
- `STORAGE_DRIVER` - `local` atau `supabase`.
- `SUPABASE_*` - opsional untuk integrasi Supabase.
- `WHATSAPP_*` - mock default; real butuh kredensial.
- `BILLING_PROVIDER` / payment gateway - mock default.

## Integrasi & batasan (jujur)

- **Supabase Auth**: dashboard login/signup/reset/logout/verifikasi email/session refresh menggunakan Supabase SDK; API memverifikasi Bearer token Supabase dan memetakan ke user lokal (`supabase_user_id`) untuk menjaga workspace/role. Migrasi user lama: jangan buang data; password hash lama tidak bisa diimpor ke Supabase Auth (gunakan reset/invite flow). Lihat `docs/deployment-cloudflare-supabase-tigris.md`.
- **Supabase PostgreSQL + RLS**: migrasi SQL tetap sumber kebenaran; RLS baseline disertakan. Enforcement utama saat ini: otorisasi API (membership/role) + RLS defense-in-depth. Akses SQL pooled/privileged harus dikonfigurasi eksplisit jika ingin RLS DB-level penuh (lihat dokumen).
- **Tigris / S3-compatible storage**: upload melalui API. Aset publik (logo/cover) bisa punya URL publik; dokumen verifikasi privat hanya lewat signed URL singkat setelah otorisasi. Jangan expose secret ke browser.
- **WhatsApp Business Platform**: mock provider aktif untuk dev. Adapter real butuh kredensial Meta/provider, template pesan, persetujuan, webhook publik, dan biaya. Tidak ada pesan nyata terkirim.
- **Payment gateway Indonesia**: mock checkout saja. Tidak ada pembayaran nyata.
- **E-signature / e-meterai / domain / AI**: hanya rencana/extension point ("Segera hadir"), tidak aktif.
- **Verifikasi**: review manual internal TandaUsaha (mock proses). Bukan verifikasi pemerintah/KYC tersertifikasi.
- **Kebijakan privasi & S&K**: draf, perlu review hukum.

## Tes integrasi database

Tes integrasi API (`apps/api/test/integration.db.test.ts`) berjalan terhadap **database Postgres lokal khusus tes** (`TEST_DATABASE_URL`) dan menjalankan migrasi ke DB tersebut (schema di-reset untuk determinisme). Tes ini **tidak di-skip**.

- Default lokal/CI: Postgres Docker Compose lokal (bukan production).
- Jangan arahkan `TEST_DATABASE_URL`/`DATABASE_URL` ke production.
- Suite ini memakai **adapter auth test (token verifier injection)** untuk memetakan user lokal; ini **bukan bukti** bahwa Supabase Auth/RLS production nyata sudah bekerja. Untuk verifikasi Supabase Auth + RLS nyata, gunakan local Supabase stack terpisah (lihat `docs/deployment-cloudflare-supabase-tigris.md`).

Contoh lokal:

```bash
docker compose up -d postgres
docker compose exec -T postgres psql -U tandausaha -d postgres -c "CREATE DATABASE tandausaha_test OWNER tandausaha;" || true
TEST_DATABASE_URL=postgres://tandausaha:tandausaha@localhost:5432/tandausaha_test bun run --filter @tandausaha/api test
```

## Catatan deployment (tanpa deploy)

- `apps/api`: entrypoint Worker (`src/worker.ts`) + Node dev (`src/index.ts`). Gunakan `nodejs_compat`; DB pooled/Hyperdrive untuk transaksi.
- `apps/web`: Astro Cloudflare adapter (SSR) + `trailingSlash: 'never'` + middleware redirect 301 (query dipertahankan).
- `apps/dashboard`: static SPA build (Cloudflare Pages/static hosting).
- Lihat `docs/deployment-cloudflare-supabase-tigris.md` untuk resource/secret/config manual, strategi migrasi user Supabase Auth, RLS enforcement, dan limitasi signed URL.
- Jangan deploy tanpa mengganti secret, meninjau RLS/policy, konfigurasi HTTPS, CORS, dan review hukum.

## Lisensi

Internal/proprietary by project owner (belum ditentukan).
