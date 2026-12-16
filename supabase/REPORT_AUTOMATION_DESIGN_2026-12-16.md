# Desain Sistem Laporan Otomatis — Tahap 12
Tanggal audit: 16 Desember 2026
Branch dasar: `main` @ `1b5ace6d2b71a0efeefcc7b810b7bf363dcfd3a4`
Status: desain teknis; belum ada perubahan aplikasi, database, atau pengiriman email.

## 1. Keputusan yang sudah ditetapkan
- Media distribusi laporan: **Email**.
- Jadwal, jenis laporan, penerima, zona waktu, dan format akhir masih perlu diatur oleh Master Admin; tidak ada nilai default operasional yang ditanam berdasarkan asumsi.
- Production branch tetap `main`. Semua implementasi Tahap 12 dikerjakan di `preview_tahap_12`.

## 2. Audit modul Rekap Laporan saat ini
File utama: `index.html`.

Fungsi/komponen yang teridentifikasi:
- `laporan()`: state filter dan daftar siswa laporan.
- `reportAnalysis()`: menyatukan perhitungan kehadiran, akademik, dan disiplin.
- `recapSummary()`: jumlah siswa dan ringkasan kelas/periode.
- `row()`: pemetaan kolom ke data laporan.
- `pdf()`: membentuk PDF melalui jsPDF dan AutoTable di browser.
- `renderRecapPrint()`: membentuk dokumen cetak HTML di browser.

Filter laporan yang tersedia:
- Jenis laporan: Absensi, Nilai, atau Absensi dan Nilai.
- Batch dan Kelas.
- Periode: dua minggu, satu bulan, batch/periode, keseluruhan, atau rentang tanggal.
- Jenis penilaian.
- Pencarian siswa.

Konsekuensi: proses otomatis tidak boleh memanggil fungsi browser yang bergantung pada `window`, `document`, state halaman, atau aksi unduh. Perhitungan dan penyusunan PDF perlu dipindahkan/direplikasi di sisi server dengan definisi dan pengujian kesetaraan terhadap laporan sekarang.

## 3. Audit infrastruktur terverifikasi
### GitHub dan Pages
- Repository: `roni97676-bit/yoshida-absensi-lpk`.
- Branch kerja `preview_tahap_12` dibuat dari commit `1b5ace6d2b71a0efeefcc7b810b7bf363dcfd3a4`.
- Cloudflare Pages project: `yoshida-absensi-lpk`.
- Production branch: `main`; deployment preview branch berhasil.
- Belum ada custom domain yang terpasang ke Pages project.

### Supabase
- Project: `Yoshida Gakkou`, PostgreSQL 17.
- Data aplikasi disimpan di `public.app_docs`; profil/role di `public.app_users`.
- `pg_cron` dan `pg_net` tidak terpasang; schema `cron` belum ada.
- Tidak ada Storage bucket saat audit.
- Edge Functions aktif: `admin-users`, `survey-admin`, `survey-sensei`, `swift-responder`.
- `admin-users` sudah memperlihatkan pola validasi JWT, pemeriksaan profil `app_users`, lalu penggunaan server secret setelah Master Admin aktif tervalidasi. Pola otorisasi setara perlu dipakai untuk pengaturan laporan.

### Cloudflare Email Service
- Akun Cloudflare saat ini belum memiliki Zone/domain pada akun yang terhubung.
- Pages project tidak memiliki custom domain.
- Email Sending API menunjukkan `recipient_mode: verified_only`; akun saat ini belum disiapkan untuk mengirim ke alamat umum yang belum diverifikasi.
- Email Sending memerlukan domain milik organisasi yang menggunakan Cloudflare DNS dan telah di-onboard untuk Email Sending. Domain `pages.dev` bukan pengganti domain pengirim yang dimiliki organisasi.
- Workers Free hanya dapat mengirim ke penerima yang diverifikasi. Pengiriman ke penerima umum memerlukan Workers Paid menurut dokumentasi Cloudflare saat audit.
- REST API Cloudflare Email Sending mendukung teks/HTML dan lampiran base64; total pesan tetap tunduk pada batas ukuran layanan.

**Prasyarat yang belum terpenuhi:** domain pengirim yang dimiliki organisasi dan dapat dikelola DNS-nya melalui Cloudflare. Jangan mengaktifkan domain, mengubah nameserver/DNS, membuat token, atau mengirim email sebelum domain dan akses pengirim disepakati.

## 4. Arsitektur yang direkomendasikan
1. **Cloudflare Worker Cron Trigger** berjalan pada interval teknis tetap (misalnya setiap 5 menit), bukan satu cron trigger untuk setiap jadwal pengguna. Worker hanya memanggil endpoint internal scheduler Supabase.
2. **Supabase Edge Function scheduler** memeriksa jadwal aktif yang sudah jatuh tempo, mengklaim pekerjaan secara aman, dan menjalankan laporan yang belum pernah dibuat untuk periode itu.
3. **Supabase Edge Function report renderer** membaca data sumber melalui server-side Supabase client, menerapkan filter yang tersimpan, menghitung ringkasan, dan membentuk PDF. Definisi kolom dan perhitungan harus dibandingkan dengan `laporan()` yang sekarang.
4. PDF disimpan pada **Supabase Storage private bucket**. Email membawa PDF sebagai attachment atau tautan bertanda tangan sesuai pilihan implementasi/ukuran.
5. **Cloudflare Email Sending REST API** dipanggil dari server function memakai API token dengan izin minimum. Token hanya disimpan sebagai Supabase Function Secret, bukan di HTML, `config.js`, GitHub, atau log.
6. Setiap run dan setiap penerima dicatat terpisah. Kegagalan satu penerima tidak boleh menghapus hasil PDF atau menggagalkan pengiriman kepada penerima lainnya.
7. Endpoint admin untuk konfigurasi jadwal hanya dapat dipakai oleh Master Admin aktif setelah JWT dan profil `app_users` divalidasi.

Alasan pemisahan: Supabase tetap menjadi sumber data/otorisasi aplikasi, Cloudflare Cron menjalankan pemicu berkala tanpa memasang `pg_cron`, dan Cloudflare Email Service menangani email melalui API resmi.

## 5. Rancangan data (belum diterapkan)
Tiga tabel khusus lebih tepat daripada memakai `app_docs`, karena policy `app_docs` saat ini tidak memberi jalur tulis khusus untuk konfigurasi dan riwayat laporan.

- `yg_report_schedules`: jenis laporan, filter, periode, zona waktu, daftar penerima, status aktif, jadwal berikutnya, pembuat, dan waktu perubahan.
- `yg_report_runs`: satu eksekusi per konfigurasi/periode, status render, path PDF, snapshot filter/periode, waktu mulai/selesai, error, dan kunci idempotensi unik.
- `yg_report_deliveries`: hasil per penerima, status, percobaan, ID pesan provider, waktu kirim, dan error terakhir.

Rancangan wajib sebelum migration:
- Unique idempotency key untuk schedule + periode laporan.
- Unique key untuk run + alamat penerima yang dinormalisasi.
- Klaim pekerjaan atomik agar dua trigger tidak memproses jadwal yang sama.
- Status terpisah: pending, processing, sent/success, failed, retrying, dan skipped/cancelled sesuai kebutuhan akhir.
- Retry hanya untuk error sementara; validasi alamat, domain, suppression, atau error request tidak boleh di-retry tanpa koreksi.
- RLS ketat dan akses hanya untuk Master Admin aktif; jangan membuka tabel kepada browser tanpa policy yang dirancang dan diuji.
- Simpan PDF di bucket private, bukan bucket publik. Tetapkan retensi dan cara akses sebelum implementasi.
- Tidak membuat migration atau mengubah schema produksi sebelum SQL dan dampaknya ditinjau. Preview dan Production memakai proyek Supabase yang sama.

## 6. Idempotensi dan retry
- Kunci periode dibentuk dari schedule ID, jenis laporan, filter yang dinormalisasi, dan awal/akhir periode.
- Retry pengiriman memakai baris delivery yang sama; retry tidak boleh membentuk ulang run atau mengirim ulang kepada penerima yang sudah sukses.
- Catat respons provider, HTTP status, dan ID pesan tanpa menyimpan token atau isi PDF di log.
- Gunakan backoff terbatas untuk kegagalan sementara; kegagalan permanen memerlukan koreksi administrator.
- Cegah run bersamaan dengan claim/lock pada database, bukan hanya pemeriksaan di Worker.

## 7. Pengujian yang wajib
1. Unit test perhitungan dan mapping kolom untuk ketiga jenis laporan, termasuk filter Batch/Kelas/Periode/Jenis Penilaian.
2. Bandingkan hasil server-side dengan PDF manual untuk sampel data yang sama.
3. Uji data kosong, siswa nonaktif, periode batas, tanggal tanpa absensi, nilai kosong, disiplin kosong, dan filter kelas/batch.
4. Uji pembuatan PDF dan file di private Storage.
5. Uji scheduler dengan jadwal dummy yang disetujui; jangan mengubah data siswa aktif.
6. Uji email ke alamat milik tim yang telah diverifikasi, lalu cek inbox dan attachment.
7. Uji kegagalan provider, retry, duplikasi trigger, satu penerima gagal, dan pembatasan hak akses.
8. Uji halaman lain yang memakai data sumber tidak berubah.

## 8. Hal yang masih harus dipastikan
- Domain pengirim milik organisasi yang dapat dikelola melalui Cloudflare DNS.
- Apakah penerima hanya alamat yang dapat diverifikasi pada akun saat ini, atau perlu pengiriman ke alamat umum (mempengaruhi kebutuhan Workers Paid).
- Nama/alamat pengirim setelah domain tersedia.
- Jenis laporan, jadwal, zona waktu, penerima, dan retensi arsip ditentukan melalui pengaturan aplikasi, bukan asumsi saat coding.

## 9. Batasan tahap ini
Dokumen ini hanya hasil audit dan desain. Belum ada tabel, bucket, function, Worker, secret, DNS, email, atau perubahan antarmuka yang dibuat. Tidak ada perubahan Production dan tidak ada operasi tulis pada data siswa.


## 10. Addendum — belum memiliki domain pengirim (16 Desember 2026)
Pemilik proyek mengonfirmasi bahwa LPK belum memiliki domain sendiri. Ini mengubah status integrasi email dari "tinggal konfigurasi" menjadi **prasyarat produksi belum tersedia**.

### Evaluasi Gmail API sebagai pengganti sementara
Gmail API secara teknis dapat mengirim atas nama mailbox yang sudah memberi izin OAuth `gmail.send`. Namun, ini bukan jalur produksi yang bersih untuk scheduler tanpa pengawasan:
- `gmail.send` termasuk OAuth sensitive scope dan memerlukan proses verifikasi OAuth untuk aplikasi eksternal yang dipublikasikan.
- Aplikasi OAuth external yang masih berstatus Testing hanya menghasilkan refresh token berumur 7 hari untuk scope selain identitas dasar; itu tidak cocok untuk pengiriman otomatis berkelanjutan.
- Google mengharuskan domain yang dipakai pada homepage, privacy policy, redirect URI, dan JavaScript origins pada proses verifikasi dimiliki dan diverifikasi oleh pemilik aplikasi.
- Gmail API tetap tunduk pada batas pengiriman mailbox dan token dapat dicabut/kadaluarsa.
Karena itu, Gmail API tidak dipilih sebagai solusi produksi default tanpa akun Google Workspace internal yang sesuai dan konfigurasi OAuth yang dapat dipenuhi.

### Keputusan arsitektur yang diperbarui
- Pertahankan Email sebagai media distribusi yang dipilih.
- Pertahankan generator PDF, penjadwalan, riwayat run, idempotensi, dan delivery log sebagai komponen independen dari provider email.
- Cloudflare Email Sending tetap menjadi kandidat utama setelah domain organisasi dibeli, ditambahkan ke akun Cloudflare, menggunakan Cloudflare DNS, dan Email Sending domain berhasil di-onboard.
- Cloudflare Email Sending memang mewajibkan domain pengirim yang sudah di-onboard. Akun saat ini belum mempunyai Zone dan Email Sending masih berada pada mode penerima terverifikasi saja.
- Untuk pengiriman kepada penerima umum, periksa entitlement/plan Cloudflare yang berlaku saat aktivasi; jangan mengasumsikan mode verified-only cukup untuk operasional LPK.
- Jangan membuat sender Gmail gratis melalui provider pihak ketiga sebagai workaround produksi. Brevo memperingatkan bahwa sender domain gratis seperti gmail.com tidak dapat diautentikasi dan dapat diganti dengan domain layanan atau ditolak oleh penerima.

### Perubahan status
- Media: Email — diputuskan.
- Domain pengirim: belum ada — blocker untuk produksi email.
- Provider: belum diaktifkan; Cloudflare Email Service tetap kandidat setelah domain tersedia.
- Tidak ada perubahan kode, database, RLS, secrets, DNS, atau email aktual pada addendum ini.
- Pekerjaan non-email (server-side report rendering, konfigurasi jadwal, riwayat, retry, dan pengujian internal/dry-run) dapat dilanjutkan di `preview_tahap_12`, tetapi fitur pengiriman produksi harus tetap nonaktif sampai domain dan sender disetujui.


## 11. Addendum — opsi pengiriman tanpa domain: Google Apps Script MailApp (16 Desember 2026)
Karena organisasi belum memiliki domain pengirim, alternatif sementara yang lebih ringan daripada Gmail API langsung adalah **Google Apps Script MailApp**, dengan prasyarat satu mailbox Gmail khusus/yang disetujui LPK.

Fakta layanan menurut dokumentasi Google:
- `MailApp.sendEmail()` mendukung attachment, HTML body, CC/BCC, nama pengirim, dan reply-to. `MailApp` hanya berfungsi mengirim; tidak mendapat akses membaca inbox.
- Kuota yang dipublikasikan: akun konsumen Gmail sampai 100 penerima per hari; Google Workspace sampai 1.500 penerima per hari. Batas lainnya termasuk 50 penerima per pesan, total attachment 25 MB per pesan, dan waktu eksekusi 6 menit per eksekusi. Kuota dapat berubah dan harus dipantau sebelum produksi.
- Apps Script dapat dijalankan sebagai pemilik/deployer web app; untuk endpoint yang dapat dipanggil sistem luar, autentikasi request wajib dirancang sendiri dengan signature/HMAC, timestamp, dan perlindungan replay. Rahasia disimpan pada Script Properties/secret store yang sesuai, tidak di URL, HTML, atau repository.
- Pengiriman akan tampil dari alamat Gmail mailbox yang mengotorisasi script. Mengubah nama tampilan tidak mengubah alamat pengirim. Opsi no-reply khusus MailApp hanya tersedia untuk akun Google Workspace, bukan akun Gmail konsumen.

Rancangan sementara yang disarankan:
1. Pertahankan Cloudflare Worker Cron dan Supabase Edge Function scheduler/renderer.
2. Tambahkan adapter provider terpisah yang meneruskan permintaan pengiriman ke Apps Script Web App yang berjalan sebagai pemilik mailbox LPK.
3. Apps Script memvalidasi signature/timestamp/nonce sebelum memanggil MailApp; hasil provider dikembalikan dan dicatat per penerima.
4. Batasi ukuran lampiran, penerima, dan laju pengiriman; baca kuota tersisa sebelum mengirim dan tandai delivery tertunda saat kuota habis.
5. Email provider dibuat sebagai konfigurasi yang dapat diganti. Setelah LPK memiliki domain, adapter Apps Script dapat diganti dengan Cloudflare Email Sending tanpa mengubah modul laporan, jadwal, atau riwayat.

### Status dan batas aktivasi
- Opsi sementara terpilih untuk evaluasi: Apps Script MailApp — **belum dibuat atau diotorisasi**.
- Gmail API langsung tidak dipilih sebagai default karena scope `gmail.send` termasuk sensitive scope dan setup OAuth eksternal menambah beban verifikasi/token. Penggunaan Apps Script MailApp menghindari kebutuhan Gmail API langsung, tetapi tetap memerlukan persetujuan dan otorisasi pemilik mailbox.
- Sebelum implementasi konektor, LPK perlu menunjuk mailbox Gmail khusus/resmi yang boleh menjadi alamat pengirim dan pemiliknya bersedia mengotorisasi Apps Script. Jangan memakai akun pribadi staf tanpa persetujuan.
- Belum ada email yang dikirim, Apps Script yang dibuat, token/secret disimpan, atau konfigurasi akun Google yang diubah.
- Batas 100 penerima/hari untuk Gmail konsumen dapat cukup untuk pengiriman laporan berkala berskala kecil, tetapi harus dibandingkan dengan jumlah penerima aktual sebelum persetujuan produksi.

Dokumentasi resmi: Google Apps Script MailApp (attachment dan sender options), Apps Script quotas, Apps Script web app execution identity, Gmail API scope classification, dan Cloudflare Email Sending domain onboarding.


## 12. Status mailbox pengirim (16 Desember 2026)
- Pengguna menunjuk `roni97676@gmail.com` sebagai calon mailbox pengirim.
- Alamat mailbox sengaja tidak ditanam di repository atau source code. Nilai sender akan dikonfigurasi pada provider setelah proses otorisasi akun diselesaikan.
- Status: alamat calon pengirim sudah diberikan; izin penggunaan untuk pengiriman laporan LPK, akses Apps Script, deployment Web App, dan uji kirim masih belum dilakukan.
- Tidak ada akses ke mailbox yang diperoleh hanya dari penyebutan alamat. Jangan menganggap akun telah terhubung atau mengirim email.


## 13. Keputusan final mode pengiriman: manual atas tindakan Master Admin
Keputusan pengguna (16 Desember 2026): **pengiriman tidak memakai jadwal otomatis**. Jadwal berkala/cron dibatalkan untuk fitur 4D. Sistem tidak boleh mengirim laporan hanya karena waktu tertentu tiba. Laporan hanya dikirim setelah Master Admin menekan tombol pengiriman dan mengonfirmasi ringkasan pengiriman.

### Posisi antarmuka
Buat halaman/menu baru **Pengiriman Laporan**, hanya tampil untuk Master Admin aktif. Menu ini terpisah dari menu **Rekap Laporan** yang sudah ada, agar alur cetak/unduh manual yang lama tidak berubah.

Isi halaman:
1. **Pilih laporan**: jenis (Absensi, Nilai, Absensi + Nilai), Batch, Kelas, Periode, Jenis Penilaian, lalu tampilkan ringkasan penerima dan jumlah siswa.
2. **Pratinjau / Buat PDF**: membuat atau mempratinjau file tanpa mengirim email.
3. Tombol utama **Kirim Laporan Sekarang**: diletakkan di bawah pratinjau/ringkasan laporan. Tombol dinonaktifkan sampai filter valid, PDF siap, dan penerima terverifikasi. Klik membuka konfirmasi yang menampilkan jenis laporan, rentang periode, jumlah siswa, dan seluruh alamat penerima. Email baru dikirim setelah konfirmasi kedua.
4. **Pengaturan Email & Uji Kirim**: kartu terpisah untuk mengelola penerima. Tombol **Kirim Tes Email** ditempatkan di kartu ini dan hanya mengirim pesan uji tanpa data siswa ke mailbox pengirim/admin yang disetujui. Tombol ini bukan tombol pengiriman laporan aktual.
5. **Riwayat Pengiriman**: daftar seluruh percobaan aktual dan tes, penerima, waktu, status, detail error, serta aksi kirim ulang hanya untuk delivery yang gagal.

### Arsitektur yang diperbarui
- Hapus kebutuhan Worker Cron Trigger dan fungsi scheduler berkala dari scope 4D.
- PDF generator server-side, penyimpanan private, pengiriman provider Gmail, audit/riwayat, dan retry untuk delivery yang gagal tetap diperlukan.
- Endpoint pengiriman dipanggil hanya oleh tindakan pengguna Master Admin aktif. Validasi JWT melalui `auth.getUser(token)` dan verifikasi `app_users.is_master = true` serta `active = true` dilakukan di sisi server; jangan percaya role dari browser.
- Pengiriman massal memakai snapshot parameter/filter, recipients, dan periode yang dikonfirmasi sebelum proses. Idempotency key mencegah klik ganda mengirim dua kali; retry memakai delivery yang gagal saja dan tidak mengirim ulang penerima yang sudah sukses.
- Sediakan batas konfirmasi dan tampilkan hasil per penerima setelah proses selesai. Jangan melakukan pengiriman tersembunyi atau latar belakang terjadwal.
- Email test wajib dibedakan dari email laporan; isinya hanya pesan uji dan lampiran PDF contoh tanpa data siswa.
- Riwayat tetap menyimpan siapa yang menekan tombol, waktu, filter/periode, penerima, hasil, dan alasan kegagalan.

### Perubahan model data
Tabel konfigurasi tidak lagi membutuhkan kolom cron/next_run/recurrence. Simpan konfigurasi default dan daftar penerima secara terpisah dari setiap eksekusi manual. `yg_report_runs` dan `yg_report_deliveries` tetap dipakai untuk audit dan idempotensi. Nama tabel final dan migration masih perlu review sebelum dibuat.

### Status
- Mode pengiriman otomatis berkala: **dibatalkan**.
- Mode pengiriman manual oleh Master Admin: **diputuskan**.
- Tombol laporan aktual: halaman **Pengiriman Laporan**, di bawah pratinjau dan ringkasan.
- Tombol uji email: kartu **Pengaturan Email & Uji Kirim**.
- UI menu **Pengiriman Laporan** sudah ditambahkan pada `index.html` di branch `preview_tahap_12`. Filter laporan dan pratinjau PDF awal telah diaktifkan di browser memakai snapshot data aplikasi. PDF belum dibuat di sisi server; penerima email baru tersimpan pada state halaman. Tombol kirim/uji email serta riwayat belum terhubung. Belum ada tabel, Storage bucket, fungsi backend, integrasi Gmail, atau email aktual yang dibuat.


## 14. Implementasi UI awal menu Pengiriman Laporan
Tanggal: 16 Desember 2026
- Menu **Pengiriman Laporan** ditambahkan terpisah dari **Rekap Laporan**.
- Menu disaring secara eksplisit memakai `isMaster()` dan hanya diberikan kepada profil dengan `app_users.is_master = true`. Role Sensei, Pengawas, dan Tester tidak menerima tab ini.
- Menu tersedia di navigasi desktop dan di daftar menu pada navigasi mobile.
- Halaman awal menampilkan mode manual, area pilih laporan/penerima, area akun Gmail & tes email, dan tabel riwayat kosong.
- Seluruh tombol dan field yang belum memiliki fungsi server dinonaktifkan serta diberi keterangan. Tidak ada klaim pengiriman aktif.
- Verifikasi statis: seluruh marker menu, route, role gate, dan page function ditemukan tepat satu kali; script utama lolos pemeriksaan sintaks JavaScript `new Function(...)`.
- Belum ada perubahan Supabase, konfigurasi Gmail, Storage, secret, atau pengiriman email. Production `main` tetap tidak diubah.


## 15. Implementasi tahap berikut — filter laporan dan PDF pratinjau
Tanggal: 16 Desember 2026
- Form laporan pada menu Pengiriman Laporan sekarang mengambil opsi Batch dan Kelas dari snapshot data aplikasi; pilihan jenis laporan: Absensi, Nilai, Absensi + Nilai.
- Pilihan periode aktif: satu bulan, dua minggu, seluruh periode batch, keseluruhan, dan rentang tanggal.
- Jenis penilaian dan pencarian nama/NIS mengikuti pola filter pada Rekap Laporan.
- Ringkasan jumlah siswa, rata-rata kehadiran, dan rata-rata akademik dihitung dari kelompok siswa yang sesuai filter.
- Pemetaan kolom dan rumus menggunakan helper aplikasi yang sama (`an()`, `avg()`, `gl()`, `catT()`, `CATS`, `TYPES`) serta pemfilteran jenis nilai yang digunakan `laporan()`. PDF memuat seluruh siswa yang lolos filter; tabel di layar hanya menampilkan maksimum 20 baris.
- Tombol **Pratinjau / Buat PDF** menghasilkan PDF di browser menggunakan jsPDF/AutoTable, membuka tab pratinjau, dan menyediakan tautan unduh. Tanda tangan mengikuti sensei penanggung jawab kelas dan Kepala Sensei seperti laporan manual.
- URL object PDF lama dibersihkan saat filter berubah.
- Penerima email dapat dimasukkan untuk rancangan alur; alamat dinormalisasi dan divalidasi formatnya di halaman. Belum disimpan ke database.
- Tombol **Kirim Laporan Sekarang** dan **Kirim Tes Email** tetap nonaktif. Tidak ada koneksi Gmail, endpoint pengiriman, atau email terkirim.
- Verifikasi statis terakhir: script utama lolos parsing sintaks JavaScript; menu tetap dibatasi untuk Master Admin.
- **Batas penting:** PDF saat ini adalah generator pratinjau sisi browser untuk memvalidasi isi dan kesetaraan perhitungan, bukan generator server-side final yang akan dipakai layanan email. Tahap backend berikutnya masih perlu membuat renderer tepercaya, penyimpanan private, riwayat, dan endpoint pengiriman yang memvalidasi Master Admin di server.
- Tidak ada DDL, migration, operasi tulis, perubahan RLS, Storage bucket, secret, Edge Function live, atau data siswa yang diubah. Branch produksi `main` tidak disentuh.


### Catatan verifikasi tambahan
- Filter Batch pada menu baru disamakan dengan opsi `bListActive()` yang digunakan Rekap Laporan, tanpa menambah opsi baru yang dapat menghasilkan cakupan berbeda.
- Sebelum PDF dibuat, halaman memanggil `refreshDisciplineWeeklyCache()`, lalu menghitung ulang hasil dari snapshot disiplin terbaru; ini mengikuti perilaku tombol cetak/PDF pada Rekap Laporan.
- Penerima yang diketik hanya menjadi state halaman dan belum bersifat persisten; tombol kirim tetap nonaktif.


## 16. Konfirmasi hasil perbandingan dan persiapan backend pratinjau
Tanggal: 16 Desember 2026

### Konfirmasi pengguna
- Pengguna membandingkan PDF dari **Pengiriman Laporan** dengan PDF **Rekap Laporan** menggunakan filter yang sama: Nilai, Semua Batch, Kelas Osaka, Desember 2026, Semua jenis.
- Pengguna mengonfirmasi hasilnya **sama**. Uji kesamaan hasil PDF browser untuk konfigurasi tersebut dinyatakan lulus oleh pengguna.

### Source code backend yang ditambahkan
Ditambahkan folder `supabase/functions/report-preview/`:
- `index.ts`: endpoint POST untuk membuat PDF pada sisi server.
- `deno.json`: dependency map khusus function; `pdf-lib@1.17.1` dipin.
- `index_test.ts`: empat test Deno untuk validasi filter, kesetaraan rumus/angka, kelas kedaluwarsa, pencarian, rentang tanggal, dan minggu libur.
- `README.md`: kontrak request/response dan petunjuk validasi lokal.

Endpoint dirancang:
- Memerlukan JWT valid dan memvalidasi token kembali menggunakan Supabase Auth.
- Memastikan profil `app_users` adalah Master Admin aktif (`is_master=true`, `active=true`).
- Hanya membaca koleksi `students`, `classes`, `batches`, `attendance`, `grades`, `calendar`, tabel `yg_discipline_weekly_scores`, dan profil `app_users`.
- Menggunakan filter dan perhitungan yang sama dengan Rekap Laporan: status absensi, filter jenis penilaian, rerata, predikat, disiplin mingguan dengan pengecualian libur penuh, serta penanggung jawab Sensei.
- Menghasilkan response `application/pdf`; tidak mengirim email atau menulis data ke database.
- Membatasi satu pratinjau hingga 2.000 siswa dan masing-masing sumber data hingga 50.000 baris.
- `supabase/config.toml` menambahkan `[functions.report-preview] verify_jwt = true`.

### Validasi dan batas aktivasi
- Pemeriksaan parsing JavaScript terhadap function source (setelah melepas import/guard Deno) berhasil.
- Marker otorisasi Master Admin, JWT, read-only, dan dependency PDF terpin ditemukan.
- **Deno runtime/CLI tidak tersedia pada lingkungan pengerjaan ini.** Empat test Deno sudah ditambahkan tetapi belum dapat dieksekusi, dan dependency PDF belum dapat diunduh untuk runtime test. Karena itu, type-check, test Deno, dan pembuatan PDF server-side belum diklaim lulus.
- Pada saat bagian ini ditulis, function belum di-deploy. Status terbaru setelah deployment Production dicatat pada Bagian 17 di bawah.
- Belum ada migration, tabel laporan, Storage bucket, secrets, OAuth/Gmail, atau pengiriman email.
- Preview dan Production masih memakai proyek Supabase yang sama. Sebelum endpoint di-deploy atau tabel/Storage dibuat, perlu database preview yang terisolasi dan validasi biaya/konfigurasi. Jangan menjalankan function baru terhadap data siswa aktif tanpa persetujuan pengujian.
- PDF yang saat ini dapat dihasilkan dari UI tetap PDF browser. Endpoint server-side adalah source code persiapan, belum menjadi jalur aktif pada tombol **Pratinjau / Buat PDF**.


## 17. Rollout langsung pada Production (tanpa Supabase branch berbayar)
Tanggal: 16 Desember 2026

### Keputusan dan pelaksanaan
- Mengikuti instruksi pengguna, pekerjaan dilanjutkan pada branch GitHub `main` dan proyek Supabase utama yang sudah ada. Tidak ada Supabase development branch baru yang dibuat. Percobaan create branch sebelumnya dihentikan oleh mekanisme konfirmasi biaya; tidak ada branch atau biaya branch yang dibuat/ditagihkan.
- Perubahan menu **Pengiriman Laporan** dan pemanggilan endpoint server-side dipindahkan ke `main`.
- Function `report-preview` telah dideploy langsung ke proyek Supabase Production `ptxdkdnmeorwzirhbtue`, versi 1, status ACTIVE, `verify_jwt=true`.
- Function memvalidasi access token melalui Supabase Auth, memeriksa `app_users.is_master=true` dan `active=true`, kemudian membaca data laporan. Tidak ada operasi INSERT/UPDATE/DELETE pada function ini.
- Frontend Production sekarang memanggil `/functions/v1/report-preview`, mengirim token login pengguna, lalu menerima PDF sebagai blob untuk pratinjau/unduh.
- Tombol **Kirim Laporan Sekarang** serta **Kirim Tes Email** tetap nonaktif. Tidak ada konfigurasi Gmail atau pengiriman email.

### Validasi yang sudah dilakukan
- Struktur skema Production diverifikasi read-only: `app_docs`, `app_users`, dan `yg_discipline_weekly_scores` tersedia dengan kolom yang diperlukan.
- Jumlah data pada koleksi Production saat pemeriksaan: students 28, attendance 326, grades 254, classes 2, batches 1, calendar 2.
- Deploy Edge Function berhasil; metadata Supabase menunjukkan status ACTIVE dan JWT wajib.
- Pemeriksaan sintaks JavaScript utama `index.html` pada `main` berhasil.
- Pemeriksaan marker akses Master Admin, panggilan endpoint, pengiriman token login, PDF blob, serta status tombol email nonaktif berhasil.
- Permintaan HTTP langsung untuk pengujian endpoint tidak dapat dijalankan dari lingkungan eksekusi karena DNS/network eksternal tidak tersedia. Karena itu belum ada verifikasi end-to-end dengan sesi Master Admin pada browser setelah rollout.

### Batasan tersisa
- Empat test Deno sudah tersedia di `supabase/functions/report-preview/index_test.ts`, tetapi belum dieksekusi karena Deno CLI tidak tersedia pada lingkungan ini.
- PDF server-side telah di-deploy sebagai endpoint; hasil render aktual masih perlu diuji langsung melalui browser Production. Kesamaan PDF manual yang telah disetujui pengguna sebelumnya berlaku untuk generator browser yang diuji, bukan otomatis bukti visual bahwa renderer server-side identik.
- Tidak ada migration, tabel baru, RLS, Storage bucket, secret Gmail, atau email yang dibuat/dikirim. Data siswa tidak diubah.
- GitHub `main` berubah sesuai permintaan pengguna. Production website melakukan deployment dari branch `main`.


## 18. Perbaikan permission dan konfirmasi PDF server berhasil
Tanggal: 16 Desember 2026
- Pengujian pertama pada Production menunjukkan error `permission denied for table yg_discipline_weekly_scores`.
- Investigasi menemukan tabel memiliki RLS aktif dan policy SELECT untuk `authenticated`, tetapi role `service_role` belum memiliki privilege SELECT pada tabel tersebut. Ini adalah privilege tabel, bukan kesalahan filter aplikasi.
- Memperbaiki hanya privilege baca yang diperlukan dengan:
  `GRANT SELECT ON TABLE public.yg_discipline_weekly_scores TO service_role;`
- Verifikasi setelah grant: `has_table_privilege('service_role', ..., 'SELECT') = true`; RLS masih aktif; policy tetap satu; role `anon` tetap tidak memperoleh SELECT. Pengujian query sebagai role `service_role` berhasil membaca 14 baris.
- Pengguna kemudian mengirim screenshot Production yang menunjukkan pesan "PDF berhasil dibuat oleh server dan belum dikirim." PDF gabungan Absensi + Nilai berhasil tampil di iframe, 2 halaman, untuk 28 siswa, ringkasan kehadiran 96%, dan rata-rata akademik 79.5.
- Status endpoint pratinjau server-side: **berhasil dipanggil dan menghasilkan PDF pada Production**.
- Email masih belum dikirim; tombol pengiriman laporan dan tes Gmail tetap nonaktif.
- Perubahan database hanya privilege SELECT untuk `service_role`; tidak mengubah policy/RLS, struktur schema, atau isi data.


## 19. Tahap 4D — penyimpanan penerima, pengaturan pengirim, dan riwayat
Tanggal: 16 Desember 2026

### Database Production yang dipakai
- Mengikuti instruksi pengguna, migration diterapkan pada project Supabase yang sudah ada (`ptxdkdnmeorwzirhbtue`). Tidak dibuat Supabase Branch baru.
- Tabel dibuat: `yg_report_settings`, `yg_report_recipients`, `yg_report_runs`, dan `yg_report_deliveries`.
- Keempat tabel memiliki RLS aktif tanpa policy untuk akses browser; `anon` dan `authenticated` tidak diberi privilege tabel. Hanya `service_role` yang memperoleh SELECT/INSERT/UPDATE/DELETE.
- Seed konfigurasi: sender `roni97676@gmail.com`, `sender_authorized=false`, provider `google_apps_script`.
- Setelah migration: 1 row settings, 0 recipients, 0 runs, 0 deliveries. Tidak ada laporan atau email lama yang diada-adakan.

### Edge Function `report-admin`
- Dideploy ke Supabase Production sebagai versi 1, status ACTIVE, JWT wajib.
- Memverifikasi token lewat Supabase Auth, lalu memastikan `app_users.is_master=true` dan `active=true`.
- Aksi `load`: mengambil pengaturan sender, daftar penerima, 30 run terbaru, dan maksimum 600 detail delivery.
- Aksi `save-sender`: menyimpan alamat pengirim; otorisasi selalu dipaksa tetap false.
- Aksi `save-recipients`: menyimpan set penerima aktif (maksimum 100, dinormalisasi dan dideduplikasi).
- Aksi `deactivate-recipient`: menonaktifkan penerima tanpa menghapus record agar perubahan tetap terlacak.
- Function belum mengirim email dan tidak mempunyai action untuk mengubah status sender menjadi authorized.

### UI Preview
- UI di branch `preview_tahap_12` kini memanggil `report-admin` untuk memuat/memperbarui alamat pengirim, menyimpan daftar penerima, dan membaca riwayat.
- Daftar penerima yang dikeluarkan dari daftar aktif dinonaktifkan di database, bukan dihapus.
- Riwayat menampilkan status run dan jumlah delivery yang sukses/gagal. Saat ini masih kosong karena fitur kirim belum aktif.
- Tombol **Kirim Laporan Sekarang** dan **Kirim Tes Email** tetap nonaktif.
- Cloudflare Preview berhasil deploy commit `255451e70c5d176925eb2eb660794fc1e599a5be`.

### Batasan dan verifikasi
- GitHub Production `main` tetap pada `dc994fa20b2dbdbf8484d61948baa9e64a899b74`; perubahan UI terbaru hanya berada di `preview_tahap_12`.
- Cloudflare Production tidak dideploy ulang. Cloudflare Preview menggunakan branch Preview.
- Supabase Production memang berubah pada schema karena migration yang diminta; tabel lama dan data siswa/absensi/nilai tidak dimodifikasi.
- Edge Function `report-admin` sudah aktif dan deployment berhasil. Tes end-to-end melalui sesi browser Master Admin belum dijalankan; perlu verifikasi oleh pengguna pada Preview.
- Deno CLI tidak tersedia di lingkungan kerja, sehingga file test Deno untuk `report-admin` belum dieksekusi.
- Gmail/App Script belum diotorisasi; tidak ada email yang dikirim. Pengiriman manual tetap harus menunggu konektor resmi dan pemeriksaan anti-duplikasi per recipient.


## 20. Integrasi manual Gmail — konektor dan endpoint kirim
Tanggal: 16 Desember 2026

### Google Apps Script MailApp bridge
Ditambahkan:
- integrations/google-apps-script/Code.gs
- integrations/google-apps-script/SETUP.md

Bridge menggunakan MailApp pada akun pemilik Apps Script, tanpa akses ke inbox. Pengiriman satu penerima per request dan lampiran diambil dari signed URL private Supabase Storage (bukan PDF/base64 yang ditaruh di browser). Pengamanan mencakup:
- shared HMAC-SHA256 secret yang disimpan di Script Properties dan Supabase Function Secrets, bukan Git;
- timestamp maksimal 5 menit dan nonce anti-replay;
- pemastian akun efektif Apps Script sama dengan sender pada pengaturan LPK;
- tes email hanya boleh ke mailbox sender dan tanpa data siswa;
- delivery ID idempotent, serta status sending yang tidak pasti tidak otomatis dikirim ulang;
- PDF harus berasal dari host Storage project LPK yang diizinkan dan maksimum 25 MB.

### Edge Function report-send
- Source berada di supabase/functions/report-send/ dan disimpan pada branch GitHub Preview.
- Dideploy ke project Supabase Production ptxdkdnmeorwzirhbtue, versi 2, ACTIVE, JWT wajib.
- Aksi: connect (ping bridge dan verifikasi sender), test (email tes ke akun sender), dan send (hanya setelah confirmed=true).
- Aksi send mengambil penerima dari daftar aktif database, membatasi 20 penerima per proses, meminta ulang PDF melalui report-preview, menyimpannya ke bucket privat yg-report-pdfs, mencatat satu report run dan delivery per penerima, lalu mengirim satu email per penerima.
- Bucket privat dibuat oleh function saat pengiriman pertama; saat dokumentasi ini ditulis bucket belum dibuat.
- Hasil sukses/gagal per penerima disimpan. Kesalahan jaringan/hasil provider yang tidak pasti diberi error code provider_uncertain untuk mencegah retry buta.

### UI pada Preview
- Tombol Hubungkan Gmail memanggil report-send/connect.
- Tombol Kirim Tes Email hanya aktif setelah sender terotorisasi.
- Tombol Kirim Laporan Sekarang hanya aktif setelah PDF berhasil dipratinjau, sender terotorisasi, dan daftar penerima valid. Sebelum API dipanggil browser meminta konfirmasi eksplisit yang menampilkan periode, Batch, Kelas, jumlah siswa, dan seluruh penerima aktif.
- Setelah proses kirim, UI memuat ulang riwayat dan menampilkan jumlah sukses/gagal.
- UI script utama lolos pemeriksaan parsing sintaks JavaScript.

### Prasyarat yang masih harus diselesaikan pemilik akun
Bridge belum dibuat/deploy di akun Google dan Function Secrets belum disetel. Dua Supabase Function Secrets yang diperlukan:
- REPORT_MAIL_BRIDGE_URL: URL Apps Script Web App yang berakhir /exec.
- REPORT_MAIL_BRIDGE_HMAC_SECRET: shared secret yang sama dengan Script Property YG_HMAC_SECRET.

Tambahkan juga Script Properties sesuai SETUP.md: YG_EXPECTED_SENDER_EMAIL, YG_ALLOWED_STORAGE_HOST, dan YG_HMAC_SECRET; jalankan authorizeMailApp, kemudian deploy Web App sebagai Execute as Me. Jangan kirim HMAC secret ke chat atau repository.

### Batas verifikasi
- report-send ACTIVE di Supabase, tetapi belum dapat melakukan koneksi sampai dua secrets di atas tersedia.
- Apps Script source lolos pemeriksaan parsing JavaScript; belum dijalankan di akun Google.
- Deno unit tests tersedia tetapi tidak dieksekusi pada runtime ini.
- Tidak ada email tes atau laporan yang dikirim.
- Database recipients/settings/runs/deliveries tetap dikelola melalui service-role Edge Functions. Tidak ada akses langsung anon/authenticated pada tabel laporan.
- main GitHub tetap pada commit dc994fa20b2dbdbf8484d61948baa9e64a899b74; Cloudflare Production tidak di-deploy ulang. Website baru hanya di Cloudflare Preview branch preview_tahap_12.


## 21. Penanganan kegagalan dan percobaan ulang
Tanggal: 16 Desember 2026

- report-send versi 4 telah ditambahkan ke project Supabase Production dengan JWT wajib.
- Pengiriman dibatasi maksimum 20 penerima aktif per proses manual untuk mengurangi risiko timeout dan menjaga batch tetap terkendali.
- Report PDF disimpan di private Storage bucket yg-report-pdfs saat proses kirim pertama. Bucket belum dibuat karena belum ada pengiriman aktual.
- Setiap penerima memiliki row delivery dan delivery UUID yang dipakai sebagai idempotency key di Apps Script.
- Status sent tidak diikutkan dalam percobaan ulang.
- Status failed dengan error_code provider_error dapat dipilih melalui aksi retry-failed dan tombol Ulangi Gagal di riwayat.
- Status provider_uncertain tidak dapat diulang dari UI. Master Admin diminta memeriksa Gmail Terkirim terlebih dahulu agar tidak terjadi duplikasi.
- Retry menggunakan PDF asli dari Storage melalui signed URL, bukan membuat ulang PDF dari data terbaru.
- Riwayat merangkum total terkirim, gagal, dan status belum pasti.
- UI script utama dan Apps Script lolos pemeriksaan parsing JavaScript.
- Deno test belum dijalankan karena Deno CLI tidak tersedia pada lingkungan kerja. Edge Function berhasil dideploy dan status ACTIVE.

## 22. Status terkini dan langkah aktivasi
- GitHub main tetap pada dc994fa20b2dbdbf8484d61948baa9e64a899b74. Semua perubahan website setelahnya berada di branch preview_tahap_12.
- Cloudflare Preview deployment branch preview_tahap_12 berhasil; Cloudflare Production tidak dideploy ulang.
- Supabase Production memiliki report-preview, report-admin, dan report-send (versi 4, JWT wajib).
- Database laporan: 1 settings row, 1 penerima aktif (roniesanditya@gmail.com), 0 report runs, 0 deliveries.
- Sender yang tersimpan: roni97676@gmail.com; sender_authorized=false.
- Belum ada Apps Script Web App yang dibuat atau diotorisasi, dua Function Secrets belum disetel, private bucket belum dibuat, dan belum ada email yang dikirim.
- Aktivasi memerlukan pemilik akun menyelesaikan langkah dalam integrations/google-apps-script/SETUP.md, lalu mengatur REPORT_MAIL_BRIDGE_URL dan REPORT_MAIL_BRIDGE_HMAC_SECRET di Supabase Dashboard > Project Settings > Edge Functions > Secrets.
- Sesudah konfigurasi, Master Admin menekan Hubungkan Gmail, lalu Kirim Tes Email. Hanya sesudah tes berhasil tombol kirim laporan akan tersedia.
