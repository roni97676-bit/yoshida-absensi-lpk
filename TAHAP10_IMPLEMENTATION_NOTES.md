# Tahap 10 — implementasi dashboard tanpa sidebar

Branch kerja: `preview_tahap_10`  
Basis: `main`  
Status: perubahan berada di branch Preview; belum di-merge ke `main` dan belum di-deploy Production.

## Desain yang diterapkan

- Sidebar desktop dihapus sepenuhnya dari markup aplikasi.
- Header terpadu menampilkan logo, judul halaman, profil, kalender/agenda, kontrol tema pada Dashboard, dan tombol Menu.
- Menu terpadu membuka daftar halaman yang diizinkan oleh role aktif, serta Ganti Password dan Keluar.
- Navigasi desktop memakai dua baris tetap: Aktivitas (Dashboard, Absensi, Penilaian, Monitoring, Rekap Laporan) dan Pengelolaan (Data Siswa, Data Kelas & Batch, Sensei & Akses, Riwayat Perubahan), tanpa scrollbar horizontal.\n- Isi tab desktop diambil dari daftar `tabs` yang sudah difilter oleh hak akses role aktif; tidak membuat matriks izin baru.\n- Navigasi bawah hanya muncul pada lebar layar hingga 820px; Menu mobile membuka bottom sheet.
- Dashboard memakai enam kartu akses cepat; kartu menggunakan button yang bisa difokus dan dipakai dengan keyboard.
- Statistik dirapikan dengan ukuran, label, dan slot persentase yang konsisten.
- Filter periode, batch, dan kelas disatukan. Filter yang sama mengendalikan statistik, tabel rekap kelas, dan daftar perhatian siswa; filter rekap terpisah dihapus.
- Ikon navigasi dan akses cepat memakai SVG garis satu warna.
- Panel rekap kelas, rekap kehadiran, dan siswa perlu perhatian disusun responsif.
- Banner Yoshida Gakkou dan kalender/agenda yang sudah ada tetap dipertahankan.

## Navigasi dan hak akses

- Kartu mengarah ke renderer/route yang sama dengan navigasi aplikasi; tidak menduplikasi logika halaman.
- Menu dan kartu mengikuti daftar tab hasil filter izin yang sudah ada.
- Master Admin tetap ditentukan oleh `is_master`; izin pengguna lain tetap menggunakan `perms`; pembatasan Pengawas tetap berlaku.
- Tidak menambahkan modul Angket Sensei atau Notifikasi karena route/fungsi tersebut belum ditemukan pada aplikasi yang diaudit.

## Batasan yang dipertahankan

- Tidak mengubah Supabase adapter, Auth, schema, migration, RLS, policy, Edge Function, trigger, atau data.
- Tidak mengubah fungsi CRUD modul absensi, penilaian, monitoring, laporan, siswa, kelas, maupun administrasi.
- Tidak melakukan operasi tulis/hapus untuk pengujian. Preview dan Production menggunakan proyek Supabase yang sama menurut README repository.

## Validasi statis

- Kedua blok JavaScript inline `index.html` lolos pemeriksaan sintaks dengan `new Function`.
- Pemeriksaan statis mengonfirmasi sidebar desktop tidak lagi ada di markup.
- Navigasi mobile disembunyikan secara default dan diaktifkan pada breakpoint 820px.\n- Navigasi desktop dua baris tidak memakai overflow horizontal dan tetap menggunakan handler perpindahan halaman yang sama.
- Kartu dashboard dipasang event handler setelah Dashboard dirender.
- Filter ganda `rb/rc` dihapus; baris rekap memakai filter global `F.b/F.c`.
- Perubahan branch dibanding `main` hanya mencakup `index.html`, `preview_tahap_10.html`, dan dokumen catatan ini.

## Belum diverifikasi

- Uji visual browser pada desktop/tablet/mobile.
- Klik langsung di Cloudflare Pages Preview.
- Uji login dan fungsi modul dengan akun Sensei/Pengawas.
- Keberhasilan build/deployment Cloudflare Pages setelah commit terakhir.

Jangan merge atau deploy Production sebelum pemeriksaan browser dan persetujuan pengguna.
