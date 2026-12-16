# Rancangan Pagination dan Pemuatan Data — 11 Desember 2026

**Status:** tahap analisis/desain saja. Belum ada perubahan frontend, adapter, schema, RLS, index, atau data.
**Sumber:** `index.html` dan `supabase-adapter.js` pada `main`, serta agregasi SELECT read-only dari `public.app_docs` pada 11 Desember 2026.

## 1. Kondisi data saat inspeksi

| Collection | Jumlah record | Ukuran payload data perkiraan |
|---|---:|---:|
| `audit` | 303 | 65 kB |
| `attendance` | 274 | 64 kB |
| `grades` | 190 | 51 kB |
| `students` | 28 | 4,5 kB |
| `presence` | 6 | 613 B |
| `calendar` | 2 | 796 B |
| `classes` | 2 | 214 B |
| `batches` | 1 | 24 B |

Angka adalah snapshot saat inspeksi, bukan jumlah permanen atau target kapasitas. Total data saat ini masih relatif kecil; rancangan harus mengantisipasi pertumbuhan historis tanpa merusak alur aplikasi.

## 2. Ketergantungan UI saat ini

`startSession()` membuat subscription realtime dan memuat seluruh collection ke state global:

- `S.students`, `S.classes`, `S.batches`, `S.att`, dan `S.grades` dipakai lintas Dashboard, Absensi Harian, Penilaian, Monitoring, Rekap Laporan, Data Siswa, dan Data Kelas/Batch.
- `calendar` dipindahkan ke `window._ygCalEvents` sebagai daftar lengkap untuk kalender bersama.
- `presence` dibentuk sebagai object berdasarkan ID/email untuk status online.
- `audit` sudah dibatasi 100 record terbaru melalui server-side `orderBy('at','desc').limit(100)`.
- Fungsi `sub()` membangun object dari seluruh dokumen snapshot; banyak perhitungan dashboard dan laporan membaca `S.*` secara langsung.

Karena banyak tampilan mengasumsikan dataset lengkap, menambahkan LIMIT global pada subscription `students`, `attendance`, atau `grades` akan membuat ringkasan, jumlah, tren, filter, export CSV, dan operasi massal berpotensi tidak lengkap. Pagination tidak boleh diterapkan secara global di `sub()`.

## 3. Prioritas yang disarankan

### Prioritas 1 — `audit`
- Sudah dibatasi 100 record terbaru di server.
- Pertahankan sebagai subscription terbatas untuk kebutuhan tampilan Riwayat Perubahan.
- Bila dibutuhkan riwayat lebih lama, buat tampilan arsip terpisah dengan pagination/cursor; jangan mengubah `S.audit` tanpa meninjau pemakaiannya.

### Prioritas 2 — `attendance` dan `grades`
- Dua collection ini menyimpan riwayat lintas tanggal dan merupakan kandidat pertumbuhan tertinggi.
- Dashboard, Monitoring, Rekap, dan Penilaian perlu dipetakan per kebutuhan: periode tanggal, kelas/batch, NIS, dan statistik agregat.
- Strategi yang disarankan: query server-side berdasarkan rentang waktu dan filter kelas/NIS untuk tampilan yang sedang dibuka; statistik historis yang harus mencakup seluruh periode perlu dihitung dengan query agregat/read model terpisah yang telah diuji.
- Jangan mengandalkan hanya halaman yang sedang dimuat untuk menghitung rekap seluruh periode.

### Prioritas 3 — `students`, `classes`, `batches`
- Jumlah saat ini kecil dan digunakan sebagai referensi global untuk banyak fitur.
- Pertahankan sebagai collection lengkap sampai desain pencarian/daftar siswa dan semua dependensi lintas layar disepakati.
- Jika jumlah siswa meningkat, gunakan pencarian server-side untuk daftar Data Siswa, tetapi tetap sediakan lookup minimal untuk nama/NIS/kelas yang diperlukan pada form dan rekap.

### Prioritas 4 — `calendar` dan `presence`
- Ukuran saat ini kecil.
- `presence` adalah status aktif yang perlu snapshot terkini, bukan pagination historis.
- `calendar` perlu rentang tanggal hanya jika jumlah agenda berkembang; kalender bulan yang sedang dilihat dapat mengambil rentang bulan dan rentang yang terlihat.

## 4. Desain teknis yang disarankan

1. Jangan mengubah kontrak snapshot realtime yang sudah dipakai semua layar secara langsung.
2. Tambahkan API query satu kali (non-realtime) untuk daftar besar dengan filter eksplisit: collection, rentang tanggal, kelas/batch/NIS, order, cursor, dan page size.
3. Gunakan keyset/cursor pagination dengan urutan deterministik. Untuk `app_docs`, gunakan kombinasi nilai tanggal di JSONB dan `id` sebagai tie-breaker; validasi format/tanggal dan null handling sebelum implementasi.
4. Untuk daftar aktif yang harus tetap realtime, pisahkan subscription perubahan dari pengambilan halaman: event realtime memicu invalidasi/refresh halaman atau query yang relevan, bukan memuat ulang seluruh riwayat.
5. Pertahankan perhitungan global (jumlah, rata-rata, tren, rekap) melalui query agregat/read model yang memiliki definisi periode dan filter sama dengan UI. Jangan menjumlahkan hanya halaman pertama.
6. Pastikan pagination berjalan di bawah RLS dan filter peran yang sama. Jangan menambah hak akses atau membuka data lintas kelas.
7. Uji export: ekspor semua hasil filter harus tetap mencakup seluruh hasil, bukan hanya halaman yang sedang tampil.

## 5. Rencana implementasi aman

### Fase 1 — inventaris per layar
- Petakan Dashboard, Absensi, Penilaian, Monitoring, Rekap, Data Siswa, dan kalender ke data yang benar-benar mereka perlukan.
- Catat apakah kebutuhan layar berupa seluruh dataset, satu periode, satu kelas, satu siswa, atau agregat.
- Tandai setiap tindakan edit/hapus massal dan ekspor yang memerlukan daftar lengkap.

### Fase 2 — API baca terpisah
- Implementasikan helper paginated read pada adapter tanpa mengubah `sub()` dan tanpa mengubah jalur tulis.
- Uji hanya dengan query baca di Preview karena Preview dan Production menggunakan Supabase yang sama.
- Uji batas page, cursor, urutan stabil, null, duplikasi timestamp, perubahan record selama paging, dan RLS per role.

### Fase 3 — migrasi layar bertahap
- Mulai dari Riwayat Perubahan/arsip audit karena sudah memiliki batas 100.
- Lanjutkan daftar nilai/absensi dengan filter tanggal dan kelas, setelah rekap dan export menggunakan agregat lengkap.
- Migrasikan Data Siswa hanya jika ukuran dan waktu muat menunjukkan kebutuhan.

### Fase 4 — observasi
- Bandingkan ukuran respons, jumlah query, waktu respons, dan perilaku realtime sebelum/sesudah.
- Jangan menambah index sampai query final dan EXPLAIN menunjukkan kebutuhan.
- Jangan melakukan perubahan schema/RLS tanpa review dan persetujuan terpisah.

## 6. Batasan

- Tidak ada pagination yang diterapkan dalam dokumen ini.
- Tidak ada perubahan database atau data.
- Tidak ada uji tulis; Preview tetap terhubung ke Supabase Production.
- Jumlah record di atas hanya snapshot saat audit.
- Perubahan aplikasi berikutnya harus dilakukan di branch Preview dan di-merge setelah validasi browser serta persetujuan.

## 7. Status implementasi 3F — Preview, 16 Desember 2026

### Yang sudah diterapkan
- Adapter `supabase-adapter.js` memiliki `collection('students').page(offset, limit, filters)`.
- Query daftar siswa Monitoring memakai filter `classIds` dan pencarian NIS/nama di Supabase/PostgREST, bukan mengambil seluruh hasil filter untuk tabel.
- Ukuran halaman UI: 50 siswa.
- Respons mengembalikan `total` hasil filter, dokumen halaman aktif, dan `hasMore`.
- UI Monitoring memiliki status memuat, status gagal + Coba lagi, halaman sebelumnya/berikutnya, filter batch/kelas, dan pencarian dengan jeda 250 ms.
- Jalur subscription realtime dan semua jalur tulis tidak diubah.

### Batas implementasi yang masih berlaku
Pagination saat ini membatasi **daftar yang ditampilkan di Monitoring**, bukan seluruh pengambilan data aplikasi. `startSession()` masih memuat penuh `students`, `attendance`, dan `grades` ke cache realtime `S.*`. Cache tersebut masih dipakai Dashboard, Absensi, Penilaian, Rekap, pemilihan semua hasil filter, profil terpadu, dan PDF. Mengubah subscription menjadi terbatas tanpa mengganti seluruh dependensi tersebut akan membuat perhitungan atau ekspor tidak lengkap. Karena itu, implementasi ini belum mengurangi payload awal seluruh aplikasi dan belum boleh disebut optimasi pemuatan global.

Pagination menggunakan offset/range dengan urutan deterministik `classId, name, id`. Ini sesuai kebutuhan saat ini, tetapi bukan keyset pagination. Jika volume data meningkat, evaluasi cursor/keyset dan query plan secara terpisah; jangan menambah index atau mengubah schema tanpa audit dan persetujuan.

### Validasi read-only / statis yang dilakukan
- Pengujian mock terhadap adapter: 8 dari 8 pemeriksaan lulus, meliputi filter kelas kosong, validasi offset/limit, rentang inklusif, total exact, `hasMore`, dan penanda halaman terakhir.
- Query PostgreSQL read-only pada collection siswa aktif saat ini menemukan 28 siswa: 16 pada Kelas Osaka dan 12 pada Kelas Tokyo.
- Simulasi pagination read-only dengan batas 10 menghasilkan 10 + 10 + 8 baris; seluruh 28 ID unik, tanpa pengulangan antarhalaman.
- Uji pola filter kelas dan pencarian menghasilkan hitungan yang konsisten. Tidak ada INSERT, UPDATE, DELETE, migration, perubahan schema, index, atau RLS.
- Data saat ini berjumlah kurang dari ukuran halaman UI (28 < 50), sehingga aplikasi hanya memiliki satu halaman nyata. Tombol navigasi halaman kedua belum dapat diuji pada dataset aktif tanpa data dummy; tidak dibuat atau diubah data siswa untuk tujuan tersebut.

### Verifikasi yang masih diperlukan
- Uji browser memakai akun Master Admin, Pengawas, dan Sensei untuk memastikan izin, filter, pencarian, serta perpindahan halaman berjalan pada sesi nyata.
- Uji halaman kedua pada dataset lebih besar / data dummy yang disetujui. Preview dan Production masih memakai proyek Supabase yang sama, jadi jangan membuat data uji pada tabel siswa aktif.
- Uji realtime ketika data siswa berubah dan saat filter sedang dipakai.
- Ukur payload awal dan waktu muat sebelum menyebut tahap ini optimasi performa global.

**Kesimpulan status:** fitur pagination server-side untuk daftar Monitoring sudah diterapkan dan pemeriksaan query read-only/statis lulus. Tahap 3F belum ditutup sepenuhnya karena verifikasi browser/role dan uji halaman kedua belum tersedia; cache realtime global masih tetap dimuat.


## 8. Hasil UAT Monitoring Pagination dan baseline Network — 16 Desember 2026

### UAT browser yang dikonfirmasi pengguna
- Monitoring diperiksa menggunakan akun Master Admin, Pengawas, dan Sensei.
- Filter Batch, Kelas, Nama, dan NIS diperiksa.
- Realtime saat filter sedang digunakan diperiksa.
- Pilih Semua dan ekspor PDF untuk seluruh hasil filter diperiksa.
- Seluruh pemeriksaan di atas dikonfirmasi selesai oleh pengguna.
- Dataset siswa aktif saat pemeriksaan berjumlah 28, sehingga UI menampilkan 1–28 dari 28 siswa (Halaman 1/1). Halaman berikutnya dengan lebih dari 50 siswa **tidak diuji langsung** karena tidak tersedia dataset sebesar itu. Pengguna menerima kondisi saat ini sebagai aman dan tidak ingin menambahkan data dummy pada database aktif. Ini bukan bukti uji batas halaman kedua pada dataset >50.

### Baseline Network dari browser
Pengguna mengambil pengukuran melalui Chrome DevTools > Network dengan Disable cache aktif dan No throttling:
- Total: 53 requests; 1.329 kB transferred; 3.812 kB resources; Finish 49,15 detik.
- Fetch/XHR: 20 requests; 37,5 kB transferred; 226 kB resources.
- DOMContentLoaded: 2,49 detik.
- Finish bukan waktu aplikasi siap dipakai karena jaringan juga memuat aktivitas latar belakang dan koneksi realtime/WebSocket yang tetap terbuka. Angka ini dicatat sebagai baseline satu kali, bukan benchmark terkontrol atau bukti peningkatan sebelum/sesudah.

### Status dan batasan akhir 3F
- Pengujian browser role, filter, realtime, Pilih Semua, dan ekspor PDF dikonfirmasi selesai.
- Pagination UI tetap membatasi daftar Monitoring ke 50 siswa per halaman; pengambilan cache realtime global `students`, `attendance`, dan `grades` belum dipaginasi.
- Uji halaman kedua pada dataset >50 belum dilakukan; diterima pengguna sebagai aman untuk saat ini karena data aktif hanya 28 siswa.
- Baseline Network sudah diukur dan dicatat. Pengukuran pembanding sebelum optimasi tidak tersedia.
- Tidak ada penambahan data dummy, INSERT, UPDATE, atau DELETE untuk tes ini.
