# Tahap 19 — Hasil Pemeriksaan

## Ringkasan status
- Migrasi permanen telah diterapkan ke Supabase main pada 2026-12-23.
- Migrasi Supabase tercatat sebagai versi ke-22.
- Backup snapshot pra-migrasi tersedia di skema `private` untuk semua tabel yang diubah oleh Tahap 19.
- Edge Function `report-preview` telah diperbarui ke versi 2 dan aktif.
- Preview Cloudflare Pages untuk branch Tahap 19 berhasil di-build dan di-deploy.
- Pull request #51 tetap Draft dan belum di-merge.
- Uji browser end-to-end dengan sesi Master Admin dan Sensei belum dilakukan.

## Backup sebelum migrasi
Snapshot privat dibuat pada 2026-12-23 sebelum migrasi:
- `app_docs`: 1.979 baris.
- `yg_discipline_scores`: 26 baris.
- `yg_discipline_history`: 69 baris.
- `yg_discipline_weekly_scores`: 58 baris.
- `yg_student_notes`: 1 baris.

Manifest mencatat row count dan MD5 untuk setiap tabel. Pemeriksaan pra-migrasi memastikan seluruh hash snapshot sama dengan data aktif. RLS diaktifkan dan akses PUBLIC, anon, serta authenticated dicabut.

**Batas cakupan:** ini adalah snapshot baris untuk tabel yang terdampak. Snapshot tidak mencakup definisi schema, kredensial/metadata Auth, maupun objek Storage; jadi bukan backup penuh Supabase.

## Hasil migrasi Supabase main
Preflight berhasil dan migrasi selesai diterapkan. Post-check:

### Profil dan urutan NIS
- Profil siswa: 219.
- UUID permanen unik: 219.
- NIS terendah/tertinggi: YG0001–YG0219.
- Profil tanpa `student_id`: 0.
- Ketidakcocokan profil dengan registry: 0.
- Ketidakcocokan nomor urut Batch: 0.

| Batch | Siswa | NIS awal | NIS akhir |
|---:|---:|---|---|
| 1 | 7 | YG0001 | YG0007 |
| 2 | 6 | YG0008 | YG0013 |
| 3 | 7 | YG0014 | YG0020 |
| 4 | 10 | YG0021 | YG0030 |
| 5 | 9 | YG0031 | YG0039 |
| 6 | 6 | YG0040 | YG0045 |
| 7 | 16 | YG0046 | YG0061 |
| 8 | 45 | YG0062 | YG0106 |
| 9 | 37 | YG0107 | YG0143 |
| 10 | 23 | YG0144 | YG0166 |
| 11 | 25 | YG0167 | YG0191 |
| 12 | 28 | YG0192 | YG0219 |

Batch 1–11 mengikuti `sourcePdfRow`; Batch 12 mempertahankan urutan NIS lama.

### Riwayat akademik dan disiplin
- Absensi: 458 baris; profil hilang 0, UUID salah 0, ID dokumen tanggal_NIS salah 0.
- Nilai akademik: 348 baris; profil hilang 0, UUID salah 0.
- `yg_discipline_scores`: 26 baris, mismatch 0.
- `yg_discipline_history`: 69 baris, mismatch 0.
- `yg_discipline_weekly_scores`: 58 baris, mismatch 0.
- `yg_student_notes`: 1 baris, mismatch 0.
- Riwayat NIS: 438 baris — 219 NIS lama berstatus retired dan 219 NIS saat ini.
- Audit log: tetap 915 dokumen.
- Alokasi NIS berikutnya: YG0229 (counter menyimpan nilai 228).

## Uji RPC penambahan dan import
Dengan klaim sesi Master Admin sementara di dalam transaksi:
- RPC tambah satu siswa menghasilkan YG0229.
- RPC import massal dua siswa menghasilkan YG0230 dan YG0231.
- Fungsi mengikat UUID dan menulis registry/riwayat.

Transaksi uji diakhiri dengan `ROLLBACK`. Verifikasi setelah rollback:
- Siswa tetap 219.
- Counter tetap 228.
- Tidak ada profil uji tersimpan.
- Registry tetap 219 baris dan riwayat NIS tetap 438 baris.

## Edge Function dan CI
- `report-preview` dideploy ulang ke Supabase main, versi 2, status ACTIVE, JWT verification tetap aktif.
- Kode mengambil `student_id` untuk mengaitkan data absensi, nilai akademik, dan kedisiplinan dengan identitas siswa permanen.
- GitHub Actions `Stage 7 - Edge Function Tests`: sukses, run ID `51311871078`, commit `c848459583951d584a61feed7a825b29b3eeda0f`.
- Cloudflare Pages preview branch Tahap 19: deploy sukses, commit `c848459583951d584a61feed7a825b29b3eeda0f`.
- Preview URL: https://revisi-tahap-19-nis-renumber.yoshida-absensi-lpk.pages.dev

## Pemeriksaan yang masih menunggu
Uji browser langsung dengan akun Master Admin dan Sensei belum dilakukan. Perlu memeriksa:
- login dan pemuatan daftar siswa;
- pencarian profil dan filter Batch;
- pembukaan riwayat absensi, nilai, disiplin, dan catatan;
- pratinjau/ekspor laporan;
- tambah siswa dan import melalui alur normal aplikasi;
- pembaruan realtime setelah perubahan data.

Preview Pages branch terhubung ke Supabase main yang sama. Jangan membuat data siswa dummy di preview; setiap perubahan tulis akan mengubah database produksi.

## Status GitHub
- PR #51 masih Draft, terbuka, dan belum di-merge.
- Tidak ada penggabungan ke GitHub main pada tahap ini.
- Jangan merge sebelum uji browser selesai dan rilis disetujui.
