# Profil Belum Diklaim dan Klaim Bisnis

## Tujuan
- Mengimpor profil usaha publik sebagai listing `unclaimed` (belum diklaim) tanpa membuat klaim kepemilikan/verifikasi palsu.
- Memungkinkan pemilik/perwakilan berwenang mengajukan klaim, lalu admin meninjau secara manual.

## Status model
- `business_profiles.claim_status`: `unclaimed` | `claimed` | `suspended`.
- `business_profiles.source_kind`: `self_registered` | `imported_public`.
- `verification_badge` tetap terpisah dari klaim. Klaim disetujui tidak otomatis membuat status verifikasi dokumen.

## Dataset dan provenance
- Dataset: `data/imports/unclaimed-businesses-2026-05-26.json`.
- Setiap record menyimpan `sources[]` (URL sumber, tanggal cek, field, catatan). Deskripsi ditulis ringkas/faktual; jangan salin deskripsi panjang pihak ketiga.
- Jangan mengarang field. Kosongkan field yang tidak ditemukan.
- Logo/gambar pihak ketiga tidak diunduh/di-host ulang secara otomatis. Gunakan placeholder sampai pemilik mengunggah aset setelah klaim.

## Import (local/dev)
Dry-run (tanpa DB, default aman):
```bash
cd apps/api
bun run import:unclaimed:dry -- --file ../../data/imports/unclaimed-businesses-2026-05-26.json
```

Apply ke DB lokal/dev (explicit, wajib `--apply`):
```bash
cd apps/api
bun run import:unclaimed -- --file ../../data/imports/unclaimed-businesses-2026-05-26.json
```

Alternatif langsung dengan tsx (setara):
```bash
cd apps/api
# dry-run
bunx tsx --env-file=../../.env src/scripts/import-unclaimed-businesses.ts --dry-run --file ../../data/imports/unclaimed-businesses-2026-05-26.json
# apply (benar-benar import ke DB lokal/dev)
bunx tsx --env-file=../../.env src/scripts/import-unclaimed-businesses.ts --apply --file ../../data/imports/unclaimed-businesses-2026-05-26.json
```

Perilaku aman:
- Default script adalah dry-run.
- `--apply` membutuhkan `DATABASE_URL` lokal/dev. Script menolak URL yang tampak non-local/production kecuali `ALLOW_PROD_IMPORT=YES` diset eksplisit.
- Idempotent: rerun memperbarui hanya profil `unclaimed` yang cocok (slug/website) dan mengganti source records.
- Profil yang sudah `claimed` dilewati (tidak ditimpa).
- Tidak ada reset schema/DB.

## Import production
Belum dilakukan. Jangan jalankan import production tanpa konfigurasi, review, backup, dan instruksi eksplisit.

## Alur klaim
1. Pengguna login/daftar di dashboard.
2. Buka profil publik (`/[slug]`) lalu klik "Klaim bisnis ini" (tautan ke dashboard `/klaim/:slug`).
3. Pemohon mengisi nama, peran, kontak, metode bukti, penjelasan, dan pernyataan kewenangan.
4. Permohonan masuk status `pending`.
5. Admin meninjau di Dashboard Admin > Permintaan klaim profil.
6. Approve: membership owner dibuat atomik untuk workspace profil, profil menjadi `claimed`; klaim pending lain untuk profil yang sama ditolak otomatis.
7. Reject: status `rejected` dengan catatan.

## Keamanan klaim
- Klaim butuh akun terautentikasi.
- Tidak ada auto-approve dari email domain saja. Email domain resmi hanya bukti pendukung untuk review manual.
- Saat pending, pemohon tidak mendapat akses edit profil (akses workspace hanya diberikan saat approve).
- Bukti/catatan klaim disimpan di DB dan hanya terlihat ke pemohon terkait dan admin (API authz).
- Jangan minta KTP/dokumen sensitif secara default.

## Moderasi/koreksi
- Halaman publik menyediakan form "Laporkan / minta koreksi" (`inaccuracy`, `correction`, `removal`).
- Admin dapat review laporan di dashboard.
- Admin dapat menyembunyikan profil (`directory_hidden_at`) melalui endpoint admin; profil hidden tidak tampil di publik/sitemap.

## Tes
Jalankan:
```bash
bun run --filter @tandausaha/shared build
bun run --filter @tandausaha/api typecheck
bun run --filter @tandausaha/web typecheck
bun run --filter @tandausaha/dashboard typecheck
cd apps/api && bunx vitest run test/app-health.test.ts test/storage.test.ts test/invoice-pdf.test.ts test/webhook-signature.test.ts
```
Tes integrasi DB (destruktif, butuh DB test lokal terpisah):
```bash
cd apps/api
TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/tandausaha_test bunx vitest run test/integration.db.test.ts
```
