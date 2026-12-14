# Tahap 10 — implementasi UI Preview

Branch kerja: `preview_tahap_10`  
Basis: `main`  
Status: belum di-merge dan belum di-deploy Production.

## Perubahan

- Dashboard: menambahkan enam akses cepat yang menuju modul aplikasi yang memang sudah tersedia: Absensi Harian, Penilaian, Monitoring, Rekap Laporan, Data Siswa, serta Data Kelas & Batch.
- Akses cepat mengikuti izin yang sama dengan tab aplikasi yang sudah ada (`can('rekap')`, `can('siswa')`, dan pembatasan Pengawas). Tidak menambah role atau permission.
- Sidebar: mengelompokkan menu yang tersedia menjadi Utama, Akademik, Evaluasi, Pengelolaan, dan Sistem. Daftar menu tetap berasal dari hasil filter akses yang sudah ada.
- Mobile: menambahkan bottom navigation yang mengambil halaman dari daftar tab yang boleh diakses, serta bottom sheet untuk menu lainnya, ganti password, dan logout.
- Responsif, safe-area mobile, dan reduced-motion.
- `preview_tahap_10.html` adalah prototype visual statis. Angka ringkasan sengaja ditampilkan sebagai tanda em dash dan tidak terhubung ke data.

## Batasan yang dipertahankan

- Tidak mengubah Supabase adapter, Auth, schema, migration, RLS, policy, function, trigger, maupun data.
- Tidak mengubah fungsi halaman absensi, penilaian, monitoring, laporan, siswa, kelas, atau administrasi akun.
- Tidak menambahkan menu Angket Sensei atau Notifikasi karena belum ada route/modul terkait pada aplikasi yang diaudit. Tidak membuat tautan palsu.
- Master Admin tetap ditentukan oleh `is_master`; izin akun lain tetap memakai `perms`; Pengawas tetap dibatasi ke Dashboard, Monitoring, dan Rekap Laporan sesuai implementasi yang ada.

## Validasi

- JavaScript inline `index.html`: lolos pemeriksaan sintaks dengan `new Function`.
- JavaScript prototype `preview_tahap_10.html`: lolos pemeriksaan sintaks.
- Pemeriksaan diff: hanya `index.html` dan file prototype ini yang berubah pada branch.
- Belum dilakukan uji browser end-to-end atau pengujian login/CRUD. Jangan menguji operasi tulis pada data aktif: dokumentasi proyek menyatakan Preview dan Production menggunakan proyek Supabase yang sama.
