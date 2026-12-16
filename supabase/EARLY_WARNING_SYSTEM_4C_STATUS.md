# Early Warning System — Status 4C

**Branch:** `preview_tahap_12`  
**Tanggal audit:** 16 Desember 2026  
**Lingkup:** Dashboard, klasifikasi risiko siswa, dan daftar tindak lanjut data yang belum lengkap.

## 1. Fungsi yang tersedia

Early Warning System berada pada Dashboard dan menggunakan filter periode, batch, serta kelas yang sama dengan ringkasan Dashboard. Sistem mengevaluasi tiga aspek: kehadiran, nilai akademik, dan kedisiplinan mingguan. Status Alpa pada hari ini juga menjadi pemicu prioritas.

### Kriteria

- **Kehadiran:** persentase hadir = Hadir / (Hadir + Izin + Sakit + Alpa). Status Libur tidak masuk penyebut. Sinyal muncul jika di bawah 80%.
- **Akademik:** rata-rata nilai akademik pada periode terpilih; kategori `Sikap & Kedisiplinan` dikecualikan. Sinyal muncul jika di bawah 70.
- **Kedisiplinan:** rata-rata nilai mingguan pada minggu yang beririsan dengan periode; minggu tanpa hari belajar karena libur kalender tidak dihitung. Sinyal muncul jika di bawah 7/10.
- **Alpa hari ini:** menjadi sinyal tersendiri berdasarkan catatan absensi terbaru untuk hari ini.

**Prioritas tinggi** muncul bila ada minimal dua sinyal, atau salah satu kondisi kritis: kehadiran di bawah 60%, akademik di bawah 50, kedisiplinan di bawah 5/10, atau Alpa hari ini.  
**Perlu pantauan** muncul bila ada satu sinyal dan tidak memenuhi kondisi prioritas tinggi.  
**Stabil** hanya diberikan jika tidak ada sinyal dan ketiga aspek memiliki data.  
**Data belum cukup** berarti satu atau lebih aspek belum tersedia tanpa sinyal lain yang sudah terdeteksi. Status ini tidak dianggap aman.

## 2. Perubahan tahap ini

- Daftar siswa berisiko (prioritas tinggi/perlu pantauan) tetap tersedia dan bisa diperluas.
- Ditambahkan panel **Periksa siswa dengan data belum cukup**.
- Panel menampilkan nama, NIS, kelas, dan aspek yang belum tersedia: kehadiran, akademik, atau kedisiplinan.
- Daftar menampilkan 8 siswa pertama dan menyediakan tombol untuk melihat seluruh hasil bila lebih dari 8.
- Tombol **Lihat** membuka profil siswa melalui Monitoring; hak akses tetap mengikuti filter/peran yang sudah berlaku.
- Tidak ada perubahan threshold, rumus skor, data siswa, database, schema, RLS, index, atau Edge Function.

## 3. Validasi yang dilakukan

### Skenario klasifikasi

11 dari 11 skenario batas lulus: tepat di ambang, tiap aspek di bawah ambang, dua sinyal, tiap kondisi kritis, Alpa hari ini, satu aspek kosong, dan semua aspek kosong.

### Daftar data belum cukup

6 dari 6 pemeriksaan lulus: aspek yang hilang teridentifikasi, beberapa aspek kosong digabung, render daftar, tombol lihat semua, dan tautan menuju Monitoring.

### Validasi teknis

- Kedua blok JavaScript inline pada `index.html` lolos pemeriksaan sintaks setelah perubahan.
- Query PostgreSQL hanya baca, menggunakan data aktif, dan meniru ambang aplikasi. Tidak ada INSERT, UPDATE, DELETE, atau perubahan konfigurasi database.
- Untuk contoh periode **10–16 Desember 2026**, snapshot menunjukkan 26 siswa aktif dalam kelas aktif: 1 prioritas tinggi, 3 perlu pantauan, 0 stabil, dan 22 data belum cukup. Angka ini hanya snapshot saat audit, bukan nilai permanen.

## 4. Batasan yang belum diverifikasi

- Belum dilakukan uji browser dengan login akun Master Admin, Pengawas, dan Sensei.
- Belum diuji secara visual pada desktop dan layar ponsel.
- Belum diverifikasi klik **Lihat** sampai profil siswa pada sesi nyata.
- Perhitungan EWS masih memakai cache realtime penuh `S.students`, `S.att`, dan `S.grades`; ini bagian dari arsitektur aplikasi saat ini, bukan query pagination 3F.
- Preview masih menggunakan proyek Supabase yang sama dengan Production; tidak dilakukan penulisan data untuk pengujian.

**Kesimpulan:** aturan klasifikasi yang ada telah diuji secara skenario, dan daftar tindak lanjut untuk data yang belum cukup sudah ditambahkan pada Preview. 4C belum boleh dinyatakan tuntas sampai verifikasi browser dan role selesai.
