# Roadmap TandaUsaha

## Implemented (MVP lokal)

- Monorepo TS (pnpm), shared package, API Hono, dashboard React, web Astro.
- Auth email+password, sesi HttpOnly, verifikasi email, reset password (MailHog/console fallback).
- Workspace multi-tenant + membership roles (owner/admin/member) + server-side checks.
- Profil bisnis publik, slug unik/reserved, katalog, publish/unpublish, QR, direktori publik, laporan profil.
- Invoice: pelanggan, draft/issue/void/duplicate, nomor urut atomik per workspace, pembayaran manual, PDF, tautan publik token (revoke).
- Verifikasi bisnis: request + dokumen privat + review admin + audit log + badge transparan.
- WhatsApp: click-to-chat publik, mock integration/inbox, webhook signature+idempotency.
- Billing: plan/entitlement server-side, mock checkout, billing events idempotent.
- Admin platform: stats, bisnis, suspend/restore, review verifikasi, review laporan, audit log.
- Docker Compose, migrations, seed, CI.

## Mock / Boundary (butuh konfigurasi nyata)

- Supabase Auth/Storage adapter penuh (local mode default).
- WhatsApp Business Platform real send/receive production.
- Payment gateway Indonesia (Midtrans/Xendit/dll) - interface + mock only.
- Email provider produksi (Resend/SES/dll) - SMTP generic supported.

## Planned / Segera hadir (belum aktif)

- AI assistant untuk copy profil/balas pesan (dengan persetujuan & guardrails).
- Kanal tambahan (Instagram/Telegram/email inbox).
- Domain custom + provisioning otomatis.
- E-signature & e-meterai (hanya setelah kemitraan/legal/proses resmi).
- Ekspor data akun/workspace self-serve.
- Notifikasi in-app/email lanjutan.
- Multi-bahasa & analytics produk.

## Keputusan harga

Harga di UI adalah contoh placeholder yang bisa dikonfigurasi. Harga final butuh keputusan komersial.
