# Threat Model (ringkas)

## Aset penting

- Kredensial akun & sesi.
- Data workspace (pelanggan, invoice, pesan, konfigurasi).
- Dokumen verifikasi (privat).
- Token publik invoice.
- Audit log & status verifikasi.

## Aktor/ancaman

- Penyerang eksternal (credential stuffing, brute force, enumerasi).
- Pengguna tenant lain (akses lintas workspace/IDOR).
- Pengguna tanpa peran tepat (privilege escalation).
- Penyalahgunaan profil publik (impersonasi/spam).
- Webhook palsu/replay.
- Kebocoran data lewat upload/file URL.

## Mitigasi yang diimplementasikan

- Password di-hash (bcryptjs). Sesi random di-hash SHA-256 di DB; cookie HttpOnly + SameSite Lax.
- Rate limit pada login/register/forgot/reset/report.
- CSRF mitigasi: Origin check untuk request mutating berbasis cookie.
- Otorisasi server-side pada endpoint privat; membership+role dicek per workspace.
- RLS policies (Supabase context) sebagai defense-in-depth.
- Invoice numbering atomik via transaksi + counter row.
- Webhook signature HMAC + idempotency key (`webhook_events` unique).
- Upload dibatasi tipe/ukuran. Dokumen verifikasi tidak dipublikasikan via URL publik; download admin lewat endpoint terproteksi.
- Audit log untuk aksi penting (auth, verifikasi, billing, admin, invoice).
- Security headers via Hono `secureHeaders()`.

## Risiko/sisa (perlu hardening produksi)

- Local storage file URL untuk logo/cover bersifat publik by path; cocok untuk dev, perlu storage privat+signed URL untuk dokumen sensitif di produksi.
- Rate limit in-memory (bukan distributed) - cukup untuk single instance/dev.
- Belum ada MFA, device/session management UI, dan deteksi anomali.
- Email deliverability/SPF/DKIM/domain perlu konfigurasi produksi.
- Kebijakan retensi/penghapusan data butuh prosedur operasional final.
- Belum ada scanning malware untuk upload.
- RLS lokal tidak mengikat app role custom; server-side enforcement adalah boundary utama.
- Perlu review hukum untuk privasi/S&K dan alur verifikasi.
