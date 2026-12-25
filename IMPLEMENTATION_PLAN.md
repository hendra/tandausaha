# TandaUsaha - Rencana Implementasi

## Status: implemented (MVP lokal)

Terakhir diperbarui: 2026-12-25

## Ringkasan

Membangun fondasi SaaS TandaUsaha (monorepo TypeScript) dengan slice vertikal yang bisa dijalankan lokal:

- profil bisnis publik + direktori
- verifikasi bisnis (permintaan + review admin)
- invoicing (pelanggan, invoice, pembayaran manual, PDF/print, tautan pelanggan)
- komunikasi WhatsApp (click-to-chat + mock Business Platform inbox/webhook)
- langganan/entitlement (mock billing)
- admin platform

## Keputusan Arsitektur (asumsi)

- Package manager: pnpm (workspace).
- `apps/api`: Hono + Node adapter (local), skema siap Cloudflare Workers; PostgreSQL via `pg`.
- `apps/web`: Astro untuk marketing, direktori, halaman publik `/[slug]`, halaman legal/pricing.
- `apps/dashboard`: React + Vite SPA untuk dashboard workspace & admin platform.
- `packages/shared`: tipe, skema zod, konstanta, util uang/slug.
- Auth: email+password lokal dengan sesi server-side (cookie HttpOnly), verifikasi email & reset password via token; adapter email lokal (MailHog) + console fallback. Dibuat kompatibel dengan integrasi Supabase (env/config terdokumentasi) namun mode lokal tidak butuh kredensial Supabase.
- Storage: adapter lokal disk (`.data/uploads`) dengan antarmuka yang bisa diganti ke Supabase Storage/S3.
- DB: SQL migrations (`node-pg-migrate`) + seed.
- Docker Compose: postgres, mailhog, api, web, dashboard.

## Batasan / Integrasi Eksternal (jujur)

- Supabase Auth/Storage: antarmuka & konfigurasi disiapkan; default lokal berjalan tanpa Supabase.
- WhatsApp Business Platform: mock provider + endpoint webhook terverifikasi (HMAC) + UI inbox; adapter real behind config, tidak aktif tanpa kredensial.
- Payment gateway Indonesia: mock provider; interface untuk gateway nyata, tidak ada pembayaran nyata.
- E-signature/e-meterai/domain/AI: hanya extension point / "Segera hadir" / roadmap, bukan fitur aktif.
- Template kebijakan privasi & syarat ketentuan: draf, perlu review hukum.

## Modul & Kriteria Penerimaan

### 1. Fondasi / Tenancy

- [x] Skema DB: users, sessions, email_verification_tokens, password_reset_tokens, workspaces, workspace_memberships, roles.
- [x] Auth: register/login/logout, verifikasi email, reset password, session cookie aman.
- [x] Workspace: buat workspace, undang/ubah peran (owner/admin/member), pindah workspace.
- [x] Otorisasi server-side pada setiap endpoint privat; cek keanggotaan workspace.
- [x] RLS policies PostgreSQL untuk tabel tenant-scoped (dokumen asumsi Supabase).
- [x] Tes: isolasi tenant, permission role (unit + integration DB-gated).

### 2. Profil Bisnis Publik

- [x] CRUD profil bisnis (workspace-scoped), slug unik ternormalisasi + reserved names.
- [x] Katalog produk/layanan.
- [x] Publish/unpublish/preview, QR code.
- [x] Halaman publik `/nama-usaha` + direktori pencarian/filter/paginasi.
- [x] Metadata SEO dasar, canonical, sitemap, JSON-LD aman (sesuai konten).
- [x] Mekanisme laporan penyalahgunaan + antrian review admin.
- [x] Tes: visibilitas publik/unpublished, slug reservation.

### 3. Verifikasi Bisnis

- [x] Permintaan verifikasi + upload dokumen pendukung privat.
- [x] Status: self-declared / contact verified (jika ada) / documents reviewed by TandaUsaha.
- [x] Admin approve/reject/revoke dengan catatan + audit log.
- [x] Tampilan publik menunjukkan apa yang dicek & kapan; tanpa klaim absolut.
- [x] Tes: akses dokumen privat, audit log (gated DB test + middleware enforcement).

### 4. Invoicing

- [x] Pelanggan workspace-scoped.
- [x] Invoice CRUD/duplicate/issue/void, nomor urut per workspace (aman konkurensi).
- [x] Item, diskon, pajak opsional, IDR integer minor units.
- [x] Status: draft/issued/partially_paid/paid/overdue/void.
- [x] Pembayaran manual + audit trail.
- [x] Halaman print/PDF + tautan pelanggan aman (token) yang bisa dicabut.
- [x] Tes: kalkulasi uang, penomoran berurutan/konkurensi, akses tenant.

### 5. WhatsApp Communication

- [x] Click-to-WhatsApp link di profil.
- [x] Provider interface + mock provider.
- [x] Setup integrasi workspace + status koneksi.
- [x] Inbox percakapan/pesan (model + UI).
- [x] Webhook endpoint dengan verifikasi signature + idempotency.
- [x] Tes: webhook auth/idempotency, isolasi tenant.

### 6. Subscription/Billing

- [x] Plan free/paid (konfigurasi) + entitlement enforcement server-side.
- [x] Halaman pricing + billing dashboard.
- [x] Model subscription + mock payment provider + interface gateway.
- [x] Event billing idempotent + audit trail.
- [x] Tes: entitlement enforcement (server-side limit checks).

### 7. Admin Platform

- [x] Area admin terproteksi (platform admin terpisah).
- [x] Review laporan & verifikasi, cari bisnis, suspend/restore.
- [x] Audit aksi privileged.
- [x] Tes: akses admin only (middleware + route guard).

### 8. Platform Foundation / DX

- [x] Validasi input, rate limit sensitif, security headers, CSRF sesuai kebutuhan.
- [x] Health/readiness endpoints, structured logs tanpa rahasia.
- [x] Docker Compose, .env.example, migrasi, seed, CI.
- [x] README, roadmap, threat model, privacy/terms draft.
- [x] Tes + lint + typecheck + build.

## Urutan Eksekusi

1. Scaffold monorepo + package/tooling + Docker + DB migration framework.
2. Fondasi auth/tenant + shared validation.
3. Profil bisnis publik + direktori + report.
4. Invoicing.
5. Verifikasi + admin.
6. WhatsApp mock inbox/webhook.
7. Billing/entitlements.
8. Hardening, tests, CI, docs, polish.

## Catatan Progres

- [x] Repo diinspeksi (greenfield, hanya README + script).
- [x] Scaffold proyek.
