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


## 5. Redesain klasifikasi risiko — Preview, 16 Desember 2026

Bagian ini menggantikan kriteria klasifikasi pada Bagian 1. Tujuannya mencegah periode satu hari atau sampel kecil menghasilkan peringatan tinggi yang tidak proporsional.

### Model hasil klasifikasi

Setiap siswa masuk tepat satu kategori ringkasan:
- **Prioritas tinggi:** satu dimensi memiliki sinyal berat, atau akumulasi skor sinyal mencapai 4 poin.
- **Risiko sedang:** akumulasi skor 2–3 poin.
- **Risiko rendah:** akumulasi skor 1 poin.
- **Stabil:** ketiga dimensi memiliki bukti yang cukup dan tidak ada sinyal.
- **Data belum cukup:** belum ada sinyal, tetapi satu atau lebih dimensi belum memenuhi syarat bukti minimum.

Poin sinyal: rendah = 1, sedang = 2, tinggi = 3. Siswa yang sudah memiliki risiko tetap mempertahankan level risikonya ketika dimensi lain belum memiliki bukti cukup; kekurangan tersebut ditampilkan terpisah pada panel kelengkapan.

### Aturan per dimensi

**Kehadiran**
- Hari belajar yang diharapkan dihitung dari Senin–Jumat pada rentang terpilih, setelah dikurangi tanggal libur Kalender dan tanggal berstatus Libur (L) pada kelas.
- Perhitungan mengikuti periode masuk (joined) dan selesai (ended) siswa.
- Penilaian risiko baru dilakukan bila rentang memiliki minimal 10 hari belajar dan catatan siswa mencakup sedikitnya 80% dari hari yang diharapkan.
- Rasio tidak hadir jangka menengah = (Izin + Sakit + Alpa) / hari belajar yang diharapkan.
- 5–<10% = rendah; 10–<20% = sedang; ≥20% = tinggi; <5% tidak menimbulkan sinyal.
- Izin dan Sakit tetap dihitung sebagai hari tidak hadir dalam pola jangka menengah, selaras dengan pengukuran chronic absence yang menghitung ketidakhadiran dengan berbagai alasan. Namun, Izin atau Sakit pada satu hari tidak otomatis menghasilkan risiko tinggi.
- Alpa pada hari ini ditampilkan sebagai daftar tindak lanjut absensi terpisah. Satu catatan Alpa hari ini sendiri tidak otomatis menjadi level risiko tinggi; kejadian Alpa berulang tetap berkontribusi pada rasio kehadiran periode yang memenuhi syarat.

**Akademik**
- Kategori Sikap & Kedisiplinan dikeluarkan; hanya skor numerik 0–100 yang valid dihitung.
- Minimal 2 penilaian diperlukan untuk menetapkan tren: rata-rata <70 = sedang; rata-rata <50 = tinggi.
- Satu penilaian dengan skor <70 hanya menjadi sinyal rendah sementara dan aspek akademik tetap ditandai belum cukup sampel.
- Tidak ada penilaian, atau baru satu penilaian tanpa sinyal, berarti aspek akademik belum cukup.

**Kedisiplinan**
- Menggunakan skor mingguan 1–10.
- Minimal 2 minggu penilaian diperlukan untuk menetapkan tren: rata-rata <7 = sedang; rata-rata <5 = tinggi.
- Satu minggu dengan skor <7 hanya menjadi sinyal rendah sementara dan aspek tetap ditandai belum cukup sampel.
- Minggu yang seluruh hari belajarnya merupakan libur Kalender tidak digunakan.

### Perilaku berdasarkan filter periode

- **Hari ini / tanggal tertentu:** sampel hanya satu hari, sehingga aspek kehadiran tidak menghasilkan rasio risiko jangka menengah. Izin, Sakit, atau Alpa tidak dikonversi menjadi kehadiran 0% untuk klasifikasi risiko.
- **Periode singkat di bawah 10 hari belajar:** kehadiran ditandai belum cukup untuk menilai pola; indikator akademik dan kedisiplinan tetap dapat memberi risiko rendah/sedang/tinggi jika sampelnya memenuhi aturan masing-masing.
- **Filter historis yang tidak mencakup hari ini:** kolom absensi hari ini disembunyikan agar status hari ini tidak tercampur dengan periode lama.
- **Panel kecukupan data:** memuat siswa yang masih kekurangan bukti, termasuk siswa yang sudah memiliki sinyal risiko pada dimensi lain.

### Dasar rujukan dan batas interpretasi

- Attendance Works menggunakan chronic absence untuk mengukur hari sekolah yang terlewat karena berbagai alasan; panduannya membedakan rentang 5–9%, 10–19%, dan ≥20% sebagai tingkat risiko/keparahan yang meningkat.
- Institute of Education Sciences (IES) menekankan bahwa titik batas indikator perlu diuji dengan data dan konteks lokal; ambang dari distrik/sekolah lain tidak otomatis cocok.
- OECD juga menggambarkan EWS melalui gabungan indikator kehadiran, perilaku, dan performa akademik (ABC), sebagai alat identifikasi dan dukungan awal, bukan label permanen bagi siswa.

Ambang kehadiran 5/10/20% mengambil referensi Attendance Works. Ambang akademik 70/50 dan kedisiplinan 7/5 mempertahankan titik perhatian yang telah dipakai aplikasi, tetapi kini mensyaratkan sampel minimal. Jumlah minimum 10 hari, kelengkapan 80%, 2 penilaian akademik, 2 minggu disiplin, serta bobot gabungan merupakan **aturan operasional awal LPK**, bukan ambang universal yang telah divalidasi secara penelitian untuk Yoshida Gakkou. Evaluasi ulang setelah data beberapa periode terkumpul dan hasil tindak lanjut Sensei dapat dibandingkan.

**Catatan kalender:** kode mengasumsikan hari belajar rutin Senin–Jumat dan memakai tanggal libur/Libur (L) yang tercatat. Bila ada kelas dengan jadwal reguler selain Senin–Jumat, perlu ditambahkan jadwal belajar aktual per kelas sebelum menyimpulkan cakupan kehadiran jangka panjang.

### Validasi teknis setelah revisi

- Pemeriksaan sintaks kedua blok JavaScript inline pada index.html: **2/2 lulus**.
- Uji fungsi klasifikasi terisolasi: **18/18 skenario lulus**, mencakup Izin/Sakit/Alpa satu hari, sampel pendek, batas 5/10/20%, kelengkapan <80%, nilai akademik satu vs dua penilaian, disiplin satu vs dua minggu, kombinasi sinyal, stabil, dan data kosong.
- Query Supabase hanya baca untuk snapshot aktif pada 16 Desember 2026:
  - **Hari ini (16 Desember):** 26 siswa; 0 tinggi, 0 sedang, 0 rendah, 0 stabil, 26 belum cukup; 1 catatan Alpa ditampilkan sebagai tindak lanjut harian terpisah.
  - **7 hari (10–16 Desember):** 26 siswa; 0 tinggi, 2 sedang, 2 rendah, 0 stabil, 22 belum cukup; 1 catatan Alpa hari ini dipisahkan.
  - **17 hari (30 November–16 Desember):** 26 siswa; 3 tinggi, 3 sedang, 3 rendah, 0 stabil, 17 belum cukup.
- Snapshot di atas adalah simulasi agregat baca-saja untuk memeriksa dampak aturan baru, bukan label permanen dan bukan verifikasi visual browser.
- Tidak ada INSERT, UPDATE, DELETE, migration, perubahan schema/RLS/index, atau perubahan pada data siswa/absensi/nilai.

### Batas verifikasi tersisa

- Belum dilakukan UAT browser pada sesi Master Admin, Pengawas, dan Sensei.
- Belum diperiksa visual di desktop dan ponsel, termasuk panel Alpa hari ini, panel kecukupan bukti, dan tombol Lihat menuju Monitoring.
- Belum diverifikasi terhadap jadwal belajar resmi per kelas; aturan Senin–Jumat perlu dikonfirmasi.
- Perubahan ini tetap di preview_tahap_12. Jangan merge ke Production sebelum UAT dan persetujuan terpisah.

**Kesimpulan revisi:** logika klasifikasi EWS telah direvisi dan lulus pemeriksaan statis/skenario. Status 4C tetap menunggu UAT browser dan validasi jadwal belajar kelas sebelum boleh ditutup.
