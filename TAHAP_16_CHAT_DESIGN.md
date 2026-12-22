# Rancangan Chat Real-Time — Tahap 16

**Status:** rancangan diperbarui sesuai kebutuhan; belum diimplementasikan dan belum diterapkan ke database.  
**Branch kerja:** `REVISI_TAHAP_16`  
**Tanggal audit:** 22 Desember 2026

## Kebutuhan yang sudah dipahami

- Semua akun aktif dari semua role boleh chat.
- Ada satu wadah/menu Pesan untuk memulai chat pribadi atau membuat grup dengan akun aktif pilihan.
- Profil menampilkan titik hijau untuk pengguna online.
- Pengguna dapat menghapus pesan hanya dari tampilannya sendiri atau untuk semua peserta.
- Menu Pesan dan tiap percakapan menampilkan angka pesan yang belum dibaca.
- Pesan baru muncul tanpa refresh.

Rancangan versi awal memakai chat teks. Lampiran file, edit pesan, dan chat grup sangat besar belum termasuk.

## Temuan pada sistem saat ini

- Publikasi `supabase_realtime` sudah berisi `app_docs`, `app_users`, dan `yg_student_notes`.
- `yg_discipline_weekly_scores` belum masuk publikasi. Halaman mencoba berlangganan ke tabel itu, tetapi juga memuat ulang datanya tiap 45 detik.
- Situs sudah punya heartbeat ke collection `presence` di `app_docs`, diperbarui saat masuk dan setiap 45 detik. Indikator memakai batas 120 detik. Popup chat memakai heartbeat yang sama dan mendengarkan perubahan `app_docs` lewat Realtime untuk memperbarui titik hijau tanpa refresh.
- `realtime.messages` belum memiliki policy RLS. Migration chat menambah satu policy `SELECT` yang membatasi join ke topik chat milik pengguna aktif. Status online memakai heartbeat tabel, bukan private Presence.
- Jangan mengubah `Allow public access` untuk migration ini. Setting itu berlaku untuk seluruh proyek, sedangkan channel situs yang sekarang belum memakai `config.private`; mematikannya bisa memutus pembaruan langsung fitur lama.
- Kebijakan RLS `app_users` membatasi akun biasa pada profil sendiri; admin bisa membaca direktori. Chat perlu pencarian penerima yang aman dan hanya menampilkan data profil minimal.
- Kebijakan baca `app_docs` tidak membatasi data per percakapan. Pesan privat dan grup harus menggunakan tabel khusus.
- Cloudflare Preview dan Production memakai proyek Supabase yang sama. Migration yang dijalankan pada proyek ini berdampak pada keduanya.

## Skema yang diusulkan

### `public.yg_chat_conversations`

Satu baris untuk chat pribadi atau grup:

| Kolom | Tujuan |
|---|---|
| `id` | UUID percakapan |
| `kind` | `direct` atau `group` |
| `title` | Nama grup; kosong untuk chat pribadi |
| `created_by` | ID pembuat dari `app_users` |
| `created_at` | Waktu pembuatan |
| `direct_key` | Pasangan ID kanonis untuk mencegah chat pribadi ganda; hanya terisi untuk `direct` |

Fungsi server menghitung `direct_key` dari dua ID yang diurutkan agar satu pasangan hanya mempunyai satu chat pribadi.

### `public.yg_chat_members`

| Kolom | Tujuan |
|---|---|
| `conversation_id` | Percakapan induk |
| `user_id` | Anggota dari `app_users` |
| `member_role` | `owner` untuk pembuat grup, selain itu `member` |
| `joined_at` | Waktu bergabung |
| `left_at` | Penanda keluar/dihapus; riwayat tidak lagi terbaca setelah anggota keluar |
| `last_read_at` | Batas pesan yang sudah dibaca pengguna ini |

Primary key `(conversation_id, user_id)`. Semua peserta awal harus akun aktif. Pembuat grup menjadi `owner`; rancangan mengizinkan owner mengganti nama grup dan menambah atau mengeluarkan anggota aktif. Pembuatan chat dan perubahan anggota harus atomik melalui fungsi terbatas agar tidak tertinggal percakapan tanpa anggota akibat beberapa request terpisah.

### `public.yg_chat_messages`

| Kolom | Tujuan |
|---|---|
| `id` | UUID pesan |
| `conversation_id` | Percakapan induk |
| `sender_id` | ID pengirim |
| `body` | Teks 1–2.000 karakter; menjadi kosong setelah dihapus untuk semua |
| `created_at` | Waktu penyimpanan di database |
| `deleted_at`, `deleted_by` | Penanda hapus untuk semua peserta |

Index utama: `(conversation_id, created_at DESC, id DESC)`. Halaman mengambil 50 pesan terbaru dan memuat yang lebih lama dengan cursor.

### `public.yg_chat_message_hides`

Catatan pesan yang disembunyikan hanya dari satu akun: `message_id`, `user_id`, `hidden_at`. Primary key `(message_id, user_id)`. Ini membuat pilihan **Hapus untuk saya** tidak menghapus pesan dari peserta lain.

View `yg_chat_inbox` dapat menyediakan pesan terakhir dan jumlah belum dibaca per percakapan. View harus menggunakan `security_invoker = true` agar kebijakan RLS tabel asal tetap berlaku.

Fungsi `yg_chat_inbox_profiles` mengembalikan nama, role, dan status keanggotaan hanya untuk percakapan yang boleh dibaca pemanggil. Dengan ini UI dapat memberi nama untuk chat pribadi dan pengirim grup tanpa membuka direktori `app_users` secara luas.

## Perilaku hapus pesan

- **Hapus untuk saya:** pengguna menyembunyikan pesan hanya dari tampilannya sendiri. Pesan tetap tersedia untuk peserta lain.
- **Hapus untuk semua:** hanya penulis pesan yang boleh melakukannya. Isi pesan dihapus dan semua peserta melihat penanda “Pesan dihapus”.
- Hapus untuk semua memakai tombstone, bukan menghapus baris diam-diam. Ini menjaga urutan percakapan dan event Realtime.
- Pada rancangan awal, pemilik grup tidak menghapus pesan anggota lain. Batas waktu hapus untuk semua belum dibatasi.

## Aturan akses dan privasi

- RLS aktif untuk semua tabel chat. Tidak ada akses `anon`; hanya sesi `authenticated` dengan profil aktif.
- Percakapan dan pesan hanya bisa dibaca oleh anggota aktif percakapan itu.
- Pengirim harus sama dengan `auth.uid()` saat menambah pesan.
- Keanggotaan grup dan `last_read_at` hanya dapat diubah lewat aturan yang memastikan pengguna memiliki hak atas percakapan tersebut.
- Hapus untuk semua dan perubahan anggota grup dilakukan lewat fungsi terbatas yang memeriksa hak pengirim atau owner. Hak `EXECUTE` dicabut dari `PUBLIC` dan `anon`, lalu diberikan ke `authenticated`.
- Pemeriksaan keanggotaan lintas tabel memakai helper di schema `private`, mengikuti pola helper RLS proyek yang sudah ada, dengan `search_path` tetap dan tanpa SQL dinamis.
- Direktori pencarian hanya mengembalikan `id`, `name`, dan `role` akun aktif. Email, nomor telepon, dan `perms` tidak dikirim ke UI chat.
- Fungsi `yg_chat_directory` melayani pencarian tersebut dengan hasil terbatas; semua role akun aktif tetap masuk hasil.
- Pesan disimpan sebagai teks biasa dengan pembatasan akses RLS; rancangan ini tidak menyediakan enkripsi end-to-end.

## Online dan notifikasi

### Titik online

Gunakan collection `app_docs` `presence` yang sudah diperbarui oleh setiap sesi situs. Chat membaca `byId` dan `at`, lalu menganggap akun online jika heartbeat berumur kurang dari 120 detik. Perubahan baris `presence` dikirim lewat Realtime karena `app_docs` sudah masuk publikasi dan dibaca dengan akses aktif yang sama seperti fitur situs saat ini. Ini juga memperhitungkan akun yang membuka halaman apa pun di situs, bukan hanya popup chat.

### Kanal perubahan chat

Pesan dan percakapan menggunakan kanal privat bernama `yg-chat-data-<user_id>`. Policy `SELECT` pada `realtime.messages` hanya mengizinkan pengguna aktif bergabung ke topiknya sendiri. RLS pada tabel pesan tetap memastikan tiap event baris hanya dikirim kepada anggota percakapan. Policy ini tidak memerlukan perubahan global `Allow public access`.

### Angka pesan belum dibaca

- `last_read_at` disimpan per anggota, bukan per percakapan global.
- Jumlah belum dibaca adalah pesan setelah batas baca anggota tersebut, dari pengguna lain, yang belum dihapus untuk semua dan tidak disembunyikan oleh akun itu.
- Angka ditampilkan pada ikon/menu Pesan dan di setiap item percakapan. Angka dapat dibatasi tampilan `99+`.
- Saat percakapan dibuka dan pesan terlihat, batas baca diperbarui sehingga angka berkurang. Event pesan baru menaikkan angka secara langsung.
- Ini adalah notifikasi di dalam halaman; push notification browser/ponsel belum masuk versi awal.

## Alur chat tanpa refresh

1. Muat daftar percakapan, anggota, dan 50 pesan terbaru.
2. Berlangganan pada perubahan percakapan, keanggotaan, pesan, dan pesan tersembunyi yang dapat dilihat pengguna menurut RLS.
3. Setelah kirim, tunggu hasil simpan dan tampilkan pesan; deduplikasi berdasarkan ID jika event Realtime datang juga.
4. Event pesan baru memperbarui percakapan terbuka dan badge tanpa memuat ulang halaman.
5. Setelah koneksi pulih, ambil ulang daftar dan pesan terbaru untuk menutup celah saat perangkat offline.
6. Bersihkan listener dan Presence saat pengguna logout atau meninggalkan fitur chat. Catat status subscribe/error tanpa mencatat isi pesan.

Pesan dirender sebagai teks, bukan HTML.

## Penempatan antarmuka

Tombol Pesan berada di header, tepat di samping kartu nama akun. Tombol membuka popup di atas halaman yang sedang dipakai; pengguna tidak berpindah halaman. Popup menyediakan daftar chat, pencarian pengguna, percakapan aktif, serta pembuatan dan pengelolaan grup. Pada layar sempit popup memenuhi layar agar tetap mudah digunakan, dan tombol tutup mengembalikan ke halaman sebelumnya.

## Perubahan yang diperlukan setelah rancangan disetujui

1. Migration untuk tabel, constraint, index, grants, RLS, dan fungsi terbatas untuk pencarian direktori, membuat chat/grup, mengelola anggota, menyembunyikan/menghapus pesan, dan menandai pesan terbaca.
2. Menambahkan tabel chat ke `supabase_realtime` dan policy topik privat per pengguna pada `realtime.messages`. Status online memakai heartbeat `app_docs` yang sudah ada; pengaturan global Realtime tidak diubah.
3. Menyambungkan `index.html` ke popup chat dan `chat-app.js`/`chat-badge.js`. Persiapan antarmuka dan alur utama sudah dibuat di branch; fungsi belum aktif sebelum migration tersedia.
4. Pemeriksaan nanti memakai dua atau lebih akun dummy untuk direct chat, grup, kedua pilihan hapus, badge baca, dan titik hijau yang berubah dari heartbeat. Jangan menguji menggunakan data siswa aktif.

Perubahan Realtime untuk `yg_discipline_weekly_scores` tetap terpisah; migration chat tidak mengubah alur data siswa yang sudah ada.

## Hasil tinjauan

**Rancangan sesuai kebutuhan yang sudah diberikan.** Kontrol akses per anggota, pencarian profil minimal, tombstone untuk hapus semua, serta `last_read_at` per anggota menutup risiko utama untuk grup, hapus pesan, dan badge.

Asumsi produk yang saya tetapkan:

- semua role akun aktif, termasuk `tester`, muncul di pencarian dan dapat chat;
- owner grup dapat mengelola anggota dan nama grup;
- penulis dapat menghapus untuk semua tanpa batas waktu; peserta dapat menghapus untuk dirinya sendiri;
- status hijau berarti minimal satu sesi akun tersambung ke Realtime.

**Yang sudah disiapkan di branch:** popup chat di samping profil akun, pemilihan pengguna/grup, pengiriman langsung, status online Realtime, dua cara menghapus pesan, badge pesan belum dibaca, dan draft migration.

**Belum dilakukan:** draft migration belum dijalankan, tidak ada tabel/policy/publication database yang diubah, dan alur belum dicoba end-to-end karena Preview dan Production memakai database Supabase yang sama.

## Rujukan

- [Supabase Realtime: Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes) — tabel perlu masuk publikasi untuk mengirim event database.
- [Supabase Realtime Settings](https://supabase.com/docs/guides/realtime/settings) — `Allow public access` berlaku pada seluruh proyek dan berdampak ke semua channel.
- [Supabase Realtime Authorization](https://supabase.com/docs/guides/realtime/authorization) — akses kanal privat dibatasi dengan policy `realtime.messages`.
- [Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security) — akses tabel dibatasi dengan policy RLS.
- [Supabase Database Views](https://supabase.com/docs/guides/database/views) — `security_invoker` menerapkan hak pengguna dan RLS tabel asal pada view.
- [README proyek](https://github.com/roni97676-bit/yoshida-absensi-lpk/blob/REVISI_TAHAP_16/README.md) — Preview dan Production memakai proyek Supabase yang sama.

