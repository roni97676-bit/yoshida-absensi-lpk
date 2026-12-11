# Audit Performa Awal — 11 Desember 2026

**Ruang lingkup:** inspeksi read-only pada repository `main` dan statistik PostgreSQL Supabase aktif. Tidak ada perubahan database, index, query aplikasi, atau data.

## 1. Ringkasan temuan

1. Adapter `supabase-adapter.js` membaca semua baris untuk collection `app_docs`, lalu menjalankan sorting dan `limit` di sisi JavaScript. Opsi `.orderBy()` dan `.limit()` yang dipanggil UI saat ini tidak menjadi ORDER BY/LIMIT SQL.
2. `index.html` menggunakan `db.collection("audit").orderBy("at","desc").limit(100)`. Karena adapter menerapkan sorting dan limit setelah menerima semua baris, pembacaan audit tetap mengambil seluruh collection audit terlebih dahulu.
3. Index `app_docs_collection_idx` digunakan untuk filter `collection`; EXPLAIN planner memilih Bitmap Index Scan untuk query collection `students` dan `audit`.
4. EXPLAIN untuk pola query audit dengan `ORDER BY data->>'at' DESC LIMIT 100` menunjukkan index filter collection diikuti sort terpisah. Ini estimasi planner, bukan pengukuran eksekusi aktual.
5. Supabase Advisor menandai empat index sebagai belum digunakan. Belum ada dasar cukup untuk menghapusnya.
6. Dua partial unique index Master Admin tampak ekuivalen: `app_users_single_master_idx` dan `app_users_single_master_uidx`. Ini kandidat konsolidasi setelah pemeriksaan dependensi dan pemakaian, bukan perubahan otomatis.

## 2. Statistik saat inspeksi

Statistik `pg_stat_user_tables` (nilai kumulatif sejak reset statistik yang tidak ditentukan dalam inspeksi):

| Tabel | Estimasi live rows | Seq scans | Index scans | Total size |
|---|---:|---:|---:|---:|
| `app_docs` | 806 | 215 | 66.812 | 640 kB |
| `app_users` | 5 | 309.546 | 380.427 | 80 kB |
| `yg_discipline_history` | 20 | 171 | 107 | 80 kB |
| `yg_discipline_weekly_scores` | 14 | 444 | 172 | 64 kB |
| `yg_discipline_scores` | 12 | 284 | 26 | 48 kB |

Angka live rows pada view statistik merupakan estimasi, bukan hasil COUNT(*) yang digunakan sebagai data operasional. `app_users` sangat kecil; jumlah seq scan yang tinggi pada tabel lima baris belum membuktikan masalah performa.

Contoh query pada `pg_stat_statements` saat inspeksi:

| Pola query | Calls | Total waktu tercatat | Rata-rata tercatat |
|---|---:|---:|---:|
| Pembacaan collection `app_docs` | 25.039 | 74.030,61 ms | 2,957 ms |
| INSERT/upsert `app_docs` | 15.382 | 72.648,53 ms | 4,723 ms |
| Pembacaan `yg_discipline_weekly_scores` | 432 | 1.347,69 ms | 3,120 ms |
| Pembacaan `yg_discipline_scores` | 276 | 995,38 ms | 3,606 ms |
| Pembacaan riwayat disiplin | 194 | 477,21 ms | 2,460 ms |

Ini statistik agregat yang terlihat pada saat audit; periode sejak reset tidak diketahui. Gunakan sebagai petunjuk workload, bukan SLA atau benchmark terkontrol.

## 3. Index yang ditandai belum digunakan

Supabase Advisor (performance, severity info) melaporkan:

- `yg_discipline_history_changed_by_idx`
- `yg_discipline_history_nis_week_idx`
- `yg_discipline_scores_updated_by_idx`
- `yg_discipline_weekly_scores_updated_by_idx`

Jangan menghapus hanya berdasarkan peringatan tersebut. Index FK dapat berguna untuk operasi penghapusan/perubahan Auth user atau join yang jarang terjadi, dan statistik bisa ter-reset. Tinjau definisi query, foreign key, periode observasi, dan EXPLAIN sebelum keputusan.

## 4. Query plan

Query plan tanpa menjalankan SELECT aktual (EXPLAIN, bukan EXPLAIN ANALYZE):

### Collection students

Planner memilih `app_docs_collection_idx` melalui Bitmap Index Scan, lalu Bitmap Heap Scan pada `app_docs`.

### Audit dengan urutan timestamp dan batas 100

Planner memilih `app_docs_collection_idx` untuk filter `collection='audit'`, kemudian Sort pada `data->>'at' DESC`, lalu Limit 100. Tidak ada index yang memenuhi urutan timestamp JSONB tersebut.

Rencana ini mendukung perbaikan pertama di lapisan adapter: dorong filter, sort, dan limit ke query Supabase/PostgREST agar server hanya mengirim hasil yang diperlukan. Jangan langsung membuat expression index sebelum query SQL final dan EXPLAIN tervalidasi.

## 5. Rekomendasi bertahap

### Prioritas 1 — optimasi adapter tanpa perubahan schema
- Tambahkan dukungan server-side order/limit pada adapter hanya untuk query yang memang memintanya.
- Pertahankan bentuk snapshot `docs`, ID dokumen, dan callback realtime agar UI tidak berubah.
- Pastikan query tanpa limit tetap mengembalikan seluruh data yang diperlukan; jangan menerapkan limit global secara diam-diam.
- Uji di branch Preview dengan data uji yang aman. Karena Preview berbagi Supabase Production, gunakan uji baca saja sampai ada data dummy yang disetujui untuk uji tulis.

### Prioritas 2 — pagination untuk collection besar
- Rancang pagination untuk audit, grades, dan attendance jika pertumbuhan data membuat pengambilan penuh semakin mahal.
- Periksa setiap layar yang mengasumsikan seluruh collection sudah dimuat sebelum mengubah perilaku.
- Tentukan cursor/order yang stabil; jangan hanya menambahkan LIMIT tanpa mekanisme memuat halaman berikutnya.

### Prioritas 3 — konsolidasi index
- Verifikasi dua partial unique index Master Admin yang ekuivalen.
- Pantau index Advisor selama periode penggunaan yang representatif.
- Jangan drop index atau membuat index baru sebelum query plan dan dampak tulis/baca dibandingkan.

## 6. Batasan audit

- Tidak ada `EXPLAIN ANALYZE`, benchmark beban, atau uji tulis data aktif.
- Tidak ada index yang dibuat/dihapus.
- Tidak ada perubahan RLS, fungsi, trigger, schema, atau migration Supabase.
- Audit browser/Cloudflare visual bukan bagian dari pemeriksaan ini.
- Perubahan adapter memerlukan tahap implementasi dan validasi terpisah sebelum merge ke `main`.
## 7. Implementasi tahap pertama — branch `perf/server-side-audit-limit-20261211`

Pada 11 Desember 2026 dibuat perubahan terbatas pada `supabase-adapter.js`: untuk Query yang menggunakan `orderBy()` dan/atau `limit()`, adapter meneruskan pengurutan JSONB (`data->>field`) dan batas baris ke Supabase/PostgREST sebelum data diambil. Sorting dan pemotongan array di sisi browser dihapus dari jalur query tersebut.

Perubahan ini mempertahankan mapping snapshot `docs`, jalur `users`, dan mekanisme subscription realtime. Field pengurutan divalidasi dengan pola identifier sederhana sebelum digunakan pada path JSON. Jalur tulis (`set`, `update`, `delete`) tidak diubah.

**Status:** implementasi berada di branch kerja dan belum di-merge. Pemeriksaan source memastikan query builder memakai `.order()` dan `.limit()` server-side serta tidak lagi memanggil `rows.sort()`/`rows.slice()`. Belum ada uji browser, pengukuran latency terkontrol, atau verifikasi realtime end-to-end. Jangan menandai optimasi sebagai tervalidasi sampai pengujian tersebut selesai.

**Batasan:** query yang tidak meminta `orderBy()` atau `limit()` tetap mengambil seluruh collection sesuai perilaku sebelumnya. Tidak ada perubahan pagination umum, schema, index, RLS, atau database.
