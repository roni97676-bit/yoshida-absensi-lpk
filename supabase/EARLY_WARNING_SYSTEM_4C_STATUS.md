# Early Warning System — Status 4C

**Branch:** `preview_tahap_12`  
**Tanggal audit:** 16 Desember 2026  
**Lingkup:** Dashboard, klasifikasi risiko siswa, dan daftar tindak lanjut data yang belum lengkap.

## 1. Fungsi yang tersedia saat ini

Early Warning System berada pada Dashboard dan mengikuti filter periode, batch, serta kelas. Sistem mengevaluasi tiga aspek: pola kehadiran, nilai akademik, dan kedisiplinan mingguan. Ringkasan menampilkan lima kategori: Prioritas tinggi, Risiko sedang, Risiko rendah, Stabil, dan Data belum cukup.

Klasifikasi mengikuti waktu tersedianya data. Filter satu hari tidak menampilkan kekurangan sampel kehadiran atau nilai akademik yang memang belum waktunya tersedia. Nilai kedisiplinan mengambil minggu belajar yang sudah selesai; kekurangan nilai minggu berjalan baru ditampilkan setelah Jumat.

Rincian ambang dan cara menghitung ada pada Bagian 5, yang merupakan aturan terbaru untuk Preview.

## 2. Perubahan UI yang tersedia

- Ringkasan lima kategori risiko tersedia: Prioritas tinggi, Risiko sedang, Risiko rendah, Stabil, dan Data belum cukup.
- Daftar risiko dapat diperluas; tombol Lihat membuka profil siswa melalui Monitoring sesuai hak akses.
- Panel kelengkapan data menampilkan aspek yang belum memenuhi sampel minimum.
- Catatan Alpa hari ini ditampilkan sebagai tindak lanjut terpisah, bukan teks penjelasan panjang atau pemicu otomatis prioritas tinggi.
- Ambang lama 80% pada rekomendasi profil siswa telah dihapus agar tidak muncul peringatan terpisah yang tidak memakai sampel minimum EWS.
- Teks pengantar panjang, panel penjelasan aturan, kalimat penjelas Alpa, dan catatan footer berulang telah dihapus dari UI Dashboard.
- Perubahan hanya pada tampilan dan logika aplikasi di Preview. Tidak ada perubahan data siswa, nilai, absensi, database, schema, RLS, index, atau Edge Function.

## 3. Validasi awal dan riwayat audit

Bagian ini mencatat validasi awal EWS sebelum redesain. Hasil validasi terbaru ada pada Bagian 5 dan 6.

- Uji baseline sebelumnya: 11 dari 11 skenario klasifikasi dan 6 dari 6 pemeriksaan panel kelengkapan.
- Snapshot periode 10–16 Desember 2026 dalam laporan awal merupakan hasil aturan lama; jangan gunakan sebagai hasil aturan Preview terbaru.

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
- Penilaian risiko baru dilakukan bila rentang memiliki minimal 10 hari belajar dan catatan siswa mencakup sedikitnya 80% dari hari yang diharapkan. Jika rentang belum mencapai 10 hari belajar, aspek kehadiran tidak ditambahkan ke panel kelengkapan; tidak ada peringatan sampel 1/10 hari.
- Rasio tidak hadir jangka menengah = (Izin + Sakit + Alpa) / hari belajar yang diharapkan.
- 5–<10% = rendah; 10–<20% = sedang; ≥20% = tinggi; <5% tidak menimbulkan sinyal.
- Izin dan Sakit tetap dihitung sebagai hari tidak hadir dalam pola jangka menengah, selaras dengan pengukuran chronic absence yang menghitung ketidakhadiran dengan berbagai alasan. Namun, Izin atau Sakit pada satu hari tidak otomatis menghasilkan risiko tinggi.
- Alpa pada hari ini ditampilkan sebagai daftar tindak lanjut absensi terpisah. Satu catatan Alpa hari ini sendiri tidak otomatis menjadi level risiko tinggi; kejadian Alpa berulang tetap berkontribusi pada rasio kehadiran periode yang memenuhi syarat.

**Akademik**
- Kategori Sikap & Kedisiplinan dikeluarkan; hanya skor numerik 0–100 yang valid dihitung.
- Minimal 2 penilaian diperlukan untuk menetapkan tren: rata-rata <70 = sedang; rata-rata <50 = tinggi.
- Satu penilaian dengan skor <70 hanya menjadi sinyal rendah sementara dan aspek akademik tetap ditandai belum cukup sampel.
- Informasi nilai akademik belum tersedia hanya ditampilkan jika filter mencakup minimal 7 hari kalender. Filter satu hari sampai enam hari tidak menampilkan kekurangan nilai yang wajar belum ada.
- Dua penilaian masih menjadi syarat untuk menyimpulkan tren akademik; satu nilai rendah dapat tetap menjadi sinyal awal.

**Kedisiplinan**
- Menggunakan skor mingguan 1–10; satu baris skor mewakili satu minggu pembelajaran (Senin–Jumat).
- Pada Senin–Kamis, Dashboard menggunakan skor minggu terakhir yang sudah selesai. Minggu berjalan belum dianggap terlambat dinilai.
- Jika skor minggu berjalan sudah selesai dan belum diinput, pemberitahuan kekurangan baru muncul setelah hari Jumat. Sebelum Jumat, tidak ada peringatan kosong untuk minggu berjalan.
- Satu skor mingguan <7 menjadi sinyal rendah awal. Jika tersedia minimal dua minggu skor dalam periode, rata-rata <7 = sedang dan rata-rata <5 = tinggi.
- Minggu yang seluruh hari belajarnya merupakan libur Kalender tidak digunakan.

### Perilaku berdasarkan filter periode

- **Hari ini / tanggal tertentu (filter 1–6 hari):** tidak menampilkan kekurangan data kehadiran atau akademik yang wajar belum tersedia. Absensi satu hari tidak menghasilkan rasio pola kehadiran. Izin/Sakit tidak menjadi risiko harian; Alpa hari ini tetap tampil terpisah untuk tindak lanjut. Skor disiplin menggunakan minggu terakhir yang sudah selesai.
- **Periode minimal 1 minggu:** kekurangan data akademik mulai dapat ditampilkan. Kehadiran tetap menunggu minimal 10 hari belajar. Kedisiplinan memakai skor dari minggu-minggu lengkap yang masuk rentang filter.
- **Jumat atau sesudahnya:** jika skor minggu berjalan belum diinput, sistem dapat menampilkan satu aspek kelengkapan untuk minggu tersebut. Sebelum Jumat, hal ini disembunyikan.
- **Filter historis yang tidak mencakup hari ini:** kolom absensi hari ini disembunyikan agar status hari ini tidak tercampur dengan periode lama.
- **Panel kecukupan data:** memuat siswa yang masih kekurangan bukti, termasuk siswa yang sudah memiliki sinyal risiko pada dimensi lain.

### Dasar rujukan dan batas interpretasi

- Attendance Works menggunakan chronic absence untuk mengukur hari sekolah yang terlewat karena berbagai alasan; panduannya membedakan rentang 5–9%, 10–19%, dan ≥20% sebagai tingkat risiko/keparahan yang meningkat.
- Institute of Education Sciences (IES) menekankan bahwa titik batas indikator perlu diuji dengan data dan konteks lokal; ambang dari distrik/sekolah lain tidak otomatis cocok.
- OECD juga menggambarkan EWS melalui gabungan indikator kehadiran, perilaku, dan performa akademik (ABC), sebagai alat identifikasi dan dukungan awal, bukan label permanen bagi siswa.

Ambang kehadiran 5/10/20% mengambil referensi Attendance Works. Ambang akademik 70/50 dan kedisiplinan 7/5 mempertahankan titik perhatian yang telah dipakai aplikasi. Jumlah minimum 10 hari, kelengkapan 80%, 7 hari sebelum menampilkan kekurangan akademik, 2 penilaian akademik untuk tren, serta bobot gabungan merupakan **aturan operasional awal LPK**, bukan ambang universal yang telah divalidasi secara penelitian untuk Yoshida Gakkou. Untuk kedisiplinan, satu skor mingguan menjadi sinyal awal; penilaian tingkat sedang/tinggi menggunakan rata-rata jika tersedia dua minggu atau lebih. Evaluasi ulang setelah data beberapa periode terkumpul dan hasil tindak lanjut Sensei dapat dibandingkan.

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


## 6. Audit seluruh tampilan aktif dan penghapusan teks berulang

Audit mencakup entrypoint aplikasi utama (index.html), halaman Angket Pengawas/Sensei, halaman Preview Angket, rekomendasi di profil Monitoring, dan konten rekomendasi yang dipakai PDF.

Teks berikut tidak lagi ada pada UI aktif:
- Subjudul penjelas di bawah judul EWS.
- Panel paragraf kriteria/ambang panjang.
- Kalimat penjelas di bawah daftar konfirmasi Alpa hari ini.
- Catatan/footer tentang siswa yang belum memiliki bukti cukup.
- Kalimat pengantar berulang di panel kelengkapan data.
- Rekomendasi profil/PDF lama yang menyebut kehadiran di bawah standar 80% tanpa sampel minimum.

Bagian Rekomendasi di profil Monitoring dan PDF tetap ada untuk rekomendasi akademik. Yang dihapus hanya peringatan kehadiran lama yang tidak konsisten dengan EWS baru.

### Hasil pemeriksaan kode

- Kedua blok JavaScript inline di index.html: 2/2 lolos sintaks.
- Pemeriksaan string UI aktif: tidak ditemukan lagi teks kriteria lama, subjudul EWS, kalimat penjelas Alpa, footer penjelas, rekomendasi kehadiran 80% lama, helper ambang kehadiran yang tidak dipakai, atau catatan pengantar panel kelengkapan.
- Uji fungsi rekomendasi profil: peringatan kehadiran lama tidak muncul; rekomendasi akademik tetap berfungsi.
- Halaman Angket Pengawas, Angket Sensei, dan Preview Angket tidak memuat bagian EWS atau teks kriteria lama.

### File arsip / salinan lama

index (1).html dan ORIGINAL-Claude-Artifact.html adalah salinan HTML lama yang tidak dipanggil atau ditautkan oleh navigasi aplikasi utama. File tersebut dipertahankan sebagai referensi historis, bukan sebagai halaman aktif Yoshida Gakkou. ORIGINAL-Claude-Artifact.html masih memuat label/ambang absensi dari versi lama apabila dibuka langsung melalui URL file; hal tersebut tidak dipakai oleh aplikasi utama saat ini.

**Status:** penghapusan telah diterapkan pada semua tampilan aktif yang ditemukan di audit ini. Perubahan tetap di preview_tahap_12; Production tidak diubah.


## 7. Perbaikan panel kelengkapan dan navigasi halaman — Preview

### Arti label kelengkapan data

Pesan pada panel sekarang membedakan periode pengamatan yang terlalu pendek dari data yang memang belum tercatat pada periode tersebut:
- Kehadiran: contoh "periode terpilih hanya mencakup 1 hari belajar; perlu minimal 10 hari untuk menilai pola" berarti rentang filter hanya memiliki satu hari belajar yang dapat dipakai untuk menilai pola. Ini bukan berarti siswa absen 1 hari atau seluruh histori absensinya hanya satu catatan.
- Akademik: "tidak ada nilai pada periode terpilih" berarti tidak ditemukan nilai akademik pada rentang filter saat ini, bukan kesimpulan bahwa siswa tidak pernah memiliki nilai.
- Kedisiplinan: "tidak ada skor mingguan pada periode terpilih" berarti tidak ditemukan skor mingguan yang masuk rentang filter saat ini.
- Tombol "Lihat semua (16)" memperluas tabel dari 8 baris awal menjadi seluruh 16 baris. Tombol berganti menjadi "Tampilkan 8 pertama" untuk meringkas kembali. Jumlah 16 adalah jumlah siswa dalam panel kelengkapan, bukan jumlah siswa berisiko tinggi.

### Panel tidak lagi otomatis menutup saat data diperbarui

Penyebabnya: fungsi global \`schedule()\` memanggil \`render()\` pada pembaruan realtime, dan render Dashboard mengisi ulang \`innerHTML\` sehingga elemen \`details\` dibuat ulang dalam keadaan tertutup.

Perbaikan:
- Status buka/tutup disimpan pada state Dashboard \`window._D.missingOpen\`.
- Saat panel dibuka atau ditutup, statusnya diperbarui melalui event \`toggle\`.
- Ketika Dashboard dirender ulang atau tombol "Lihat semua" digunakan, elemen panel baru memakai status terakhir yang tersimpan.
- Perubahan ini tidak mengubah query atau data siswa.

### Kontrol gulir atas/bawah

- Ditambahkan dua tombol mengambang di sisi kanan bawah aplikasi.
- Panah atas membawa halaman ke bagian paling atas; panah bawah ke bagian paling bawah.
- Kontrol tersedia pada halaman aplikasi setelah login, tidak hanya Dashboard, dan disembunyikan saat cetak.
- Tombol memiliki label aksesibilitas dan judul bantuan; pada layar ponsel posisinya menyesuaikan safe-area.

### Pengujian

- Kedua blok JavaScript inline di \`index.html\`: **2/2 lolos pemeriksaan sintaks**.
- Uji skenario mesin klasifikasi EWS: **18/18 lulus** setelah perubahan teks.
- Pemeriksaan statis: status panel tersimpan, event toggle terpasang, tombol gulir atas/bawah tersedia, dan handler smooth-scroll ditemukan.
- Belum dilakukan uji interaksi browser langsung. Perlu UAT untuk memastikan panel tetap terbuka selama update realtime sesungguhnya dan tombol gulir bekerja dengan perangkat pengguna.

**Status:** perubahan tersedia hanya di \`preview_tahap_12\`; Production tidak berubah.


## 8. Perbaikan waktu ketersediaan data — Preview

Perbaikan ini menanggapi tampilan "1/10 hari", nilai akademik kosong pada filter satu hari, dan skor kedisiplinan mingguan yang dianggap belum tersedia setiap hari.

### Aturan tampilan terbaru
- Filter 1–6 hari: aspek kehadiran tidak menampilkan kekurangan sampel di panel. Filter tersebut memang terlalu pendek untuk mengukur pola absensi.
- Filter 1–6 hari: aspek akademik tidak menampilkan kekurangan nilai. Penilaian akademik yang tidak ada pada rentang harian bukan data yang terlambat.
- Filter minimal 7 hari: kekurangan nilai akademik dapat ditampilkan bila tidak ada penilaian dalam rentang; dua nilai tetap diperlukan untuk menyimpulkan tren.
- Skor kedisiplinan dipilih berdasarkan minggu yang sudah selesai, bukan minggu berjalan yang belum mencapai Jumat. Jika hari Jumat sudah tiba tetapi skor pekan berjalan belum diinput, skor pekan sebelumnya dapat dipakai sementara sebagai acuan sambil kekurangan pekan berjalan ditampilkan.
- Senin–Kamis: gunakan skor minggu terakhir yang selesai; tidak menampilkan kekurangan skor minggu berjalan.
- Jumat dan sesudahnya: bila skor minggu yang baru selesai belum dimasukkan, satu keterangan kekurangan dapat muncul dengan menyebut rentang minggu yang belum dinilai.
- Bila filter hanya satu hari dan belum mencapai Jumat, skor minggu terakhir dipakai jika ada; bila tidak ada, aspek kedisiplinan tidak menampilkan peringatan kosong.
- Satu skor minggu kedisiplinan <7 menjadi sinyal rendah awal; dua atau lebih skor memakai rata-rata untuk menentukan sedang (<7) atau tinggi (<5).
- Label "Data belum cukup" tidak otomatis berarti siswa bermasalah. Status Stabil tetap memerlukan bukti memadai untuk ketiga aspek.

### Data aktual yang diperiksa secara baca-saja
Tabel kedisiplinan menunjukkan minggu belajar 7–11 Desember 2026 memiliki empat skor yang sudah disimpan:
- Ardi Arya Pratama (YG014): 1/10.
- Aris Parnius Siregar (YG015): 7/10.
- Dimas Pebrian (YG001): 4/10.
- Kiki (YG007): 5/10.

Minggu 30 November–4 Desember memiliki 10 siswa dengan skor. Karena itu, untuk filter satu hari pada Rabu, 16 Desember, aplikasi memakai skor terakhir minggu 7–11 Desember jika ada, dan tidak menganggap nilai minggu 14–18 Desember terlambat sebelum Jumat.

Simulasi agregat baca-saja atas 26 siswa aktif (semua kelas, bukan filter kelas tertentu):
- **Hari ini, 16 Desember:** 0 prioritas tinggi, 0 sedang, 3 rendah, 0 stabil, 23 data belum cukup. Tidak ada baris kelengkapan hanya karena absensi atau akademik belum ada pada satu hari; skor kedisiplinan minggu 7–11 Desember tetap dapat memunculkan sinyal rendah bila di bawah 7.
- **7 hari, 10–16 Desember:** 0 tinggi, 2 sedang, 2 rendah, 0 stabil, 22 data belum cukup. Aspek akademik belum cukup untuk 16 siswa; nilai minggu 7–11 Desember belum ditemukan untuk 22 siswa. Kehadiran belum mencapai minimum 10 hari belajar sehingga tidak muncul sebagai kekurangan.
- **17 hari, 30 November–16 Desember:** 3 tinggi, 3 sedang, 3 rendah, 0 stabil, 17 data belum cukup.

### Pengujian setelah penyesuaian
- Sintaks JavaScript inline: **2/2 lolos**.
- Skenario fungsi klasifikasi: **9/9 lulus**.
- Pemilihan skor mingguan: **9/9 lulus**, termasuk filter Rabu, filter Jumat, skor pekan berjalan tersedia/tidak tersedia, minggu libur penuh, dan batas mulai/selesai siswa.
- Pengingat skor mingguan juga menghormati tanggal masuk/selesai siswa serta mengabaikan minggu tanpa hari belajar.
- Query database hanya baca. Tidak ada INSERT, UPDATE, DELETE, migration, perubahan schema/RLS/index, atau perubahan data absensi, akademik, maupun kedisiplinan.

**Status:** perbaikan aturan waktu data tersedia sudah diterapkan di Preview; belum diuji langsung melalui browser dan belum dipindahkan ke Production.
