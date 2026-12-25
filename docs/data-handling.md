# Data Handling (awal)

## Kepemilikan data

- Data usaha (profil, katalog, pelanggan, invoice, pesan) dimiliki oleh pemilik workspace/bisnis.
- TandaUsaha memproses data untuk menyediakan layanan.

## Akses

- Akses data privat dibatasi ke anggota workspace sesuai peran (owner/admin/member).
- Dokumen verifikasi privat: hanya anggota workspace terkait dan admin platform berwenang.
- Admin platform memiliki akses terbatas untuk moderasi/verifikasi; aksi diaudit.

## Retensi (asumsi awal, perlu kebijakan final)

- Akun/workspace aktif: data disimpan selama diperlukan untuk layanan.
- Token sesi/reset/verifikasi: kedaluwarsa otomatis.
- Dokumen verifikasi: disimpan selama proses review + periode audit yang ditentukan, lalu dihapus/diarsipkan sesuai kebijakan final.
- Log audit: disimpan untuk keamanan dan akuntabilitas.

## Penghapusan & ekspor (pendekatan)

- Penghapusan akun/workspace: perlu prosedur self-serve/dukungan yang menghapus/anonimkan data tenant secara terkontrol (belum fully self-serve di MVP).
- Ekspor: endpoint/fitur ekspor data workspace direncanakan; saat ini dapat dilakukan via dukungan/admin DB dengan prosedur terkontrol.
- Backup/retensi backup mengikuti kebijakan produksi final.
