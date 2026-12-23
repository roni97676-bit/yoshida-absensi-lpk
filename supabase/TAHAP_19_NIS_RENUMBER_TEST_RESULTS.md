# Tahap 19 — Hasil Pemeriksaan

## GitHub
- Pull request: #51, masih Draft dan belum di-merge.
- GitHub Actions: `Stage 7 - Edge Function Tests` berhasil untuk source, termasuk tes report-preview berbasis `student_id`.
- Pemeriksaan sintaks JavaScript inline pada `index.html`: lulus.
- Pemeriksaan sintaks `supabase-adapter.js`: lulus.

## Supabase main — dry-run transaksi
Migrasi lengkap diuji pada database main dalam transaksi yang diakhiri `ROLLBACK`. Tidak memakai Supabase Branch berbayar.

Pemeriksaan di dalam transaksi lulus:
- 219 profil memiliki UUID unik dan registry yang cocok.
- Urutan NIS sesuai Batch 1–12 dan rentang YG0001–YG0219.
- 458 absensi tetap cocok ke profil, UUID, dan ID dokumen `tanggal_NIS`.
- 348 nilai akademik tetap cocok ke profil dan UUID.
- Seluruh nilai kedisiplinan, riwayat kedisiplinan, nilai mingguan, dan catatan siswa cocok ke registry.
- Riwayat NIS memiliki 219 pasangan lama (retired) dan 219 pasangan baru (aktif).
- Audit log tetap 915 dokumen.
- Counter NIS berakhir di 228 sehingga alokasi berikutnya adalah YG0229.

## Uji RPC penambahan siswa
Dengan klaim sesi Master Admin sementara di dalam transaksi yang sama:
- RPC tambah satu siswa menghasilkan YG0229.
- RPC import massal dua siswa menghasilkan YG0230 dan YG0231.
- Validasi UUID dan pencatatan registry berhasil.

Setelah `ROLLBACK`, pengecekan ulang memastikan:
- Tabel registry dan riwayat belum ada di database.
- Kolom `student_id` belum ditambahkan pada tabel produksi.
- Jumlah siswa tetap 219, absensi 458, dan nilai akademik 348.

## Belum dilakukan
- Migrasi permanen belum diterapkan.
- Frontend belum dideploy ke produksi maupun preview yang terkoneksi ke Supabase main.
- Uji browser langsung Master Admin dan Sensei belum dilakukan.
- Backup produksi dan persetujuan final sebelum perubahan permanen masih diperlukan.

Tidak ada perubahan permanen pada database Supabase main dalam pemeriksaan ini.
