# Website Absensi LPK Yoshida Gakkou

Aplikasi absensi dan pengelolaan pembelajaran LPK Yoshida Gakkou (吉田学校).

## Arsitektur
- **Frontend:** HTML, CSS, dan JavaScript statis (`index.html`).
- **Hosting:** Cloudflare Pages yang terhubung ke GitHub.
- **Backend:** satu proyek Supabase untuk Auth dan PostgreSQL.
- **Repository:** `roni97676-bit/yoshida-absensi-lpk`.
- **Production:** branch `main`.
- **Preview:** branch pengembangan yang ditentukan untuk setiap tahap revisi.

**Penting:** Cloudflare Preview dan Production menggunakan proyek Supabase yang sama. Preview bukan database terpisah. Jangan melakukan uji tulis/hapus pada data siswa aktif. Pengujian perubahan data hanya boleh memakai data dummy yang disetujui.

## File utama
- `index.html` — antarmuka dan logika aplikasi.
- `config.js` — konfigurasi URL Supabase dan key publik yang digunakan browser.
- `supabase-adapter.js` — adapter aplikasi untuk Supabase.
- `supabase/functions/admin-users/index.ts` — Edge Function pengelolaan akun.
- `supabase/migrations/` — migration yang tercatat dan disimpan di repository.
- `supabase/SCHEMA_CURRENT_SNAPSHOT.md` — inventaris skema aktif yang dibaca langsung dari katalog database pada 11 Desember 2026.
- `supabase/legacy/schema-uat-baseline.sql` — baseline UAT lama, disimpan hanya untuk referensi historis.

## Keamanan dan konfigurasi
- Browser hanya boleh menggunakan key publik (publishable/anon sesuai konfigurasi proyek).
- Jangan pernah menaruh `service_role`, secret key, atau kredensial server di `index.html`, `config.js`, atau repository.
- Edge Function `admin-users` saat ini membaca secret melalui environment variable `SUPABASE_SECRET_KEYS` dan `SUPABASE_PUBLISHABLE_KEYS`. Nilainya disimpan di Supabase, bukan di repository.
- Jangan menghapus atau mengganti secret Edge Function hanya berdasarkan dokumentasi ini. Periksa konfigurasi aktif sebelum perubahan.
- Akun aplikasi harus memiliki sesi Auth yang valid dan profil aktif di `public.app_users`.

## Database dan migration
- `supabase/SCHEMA_CURRENT_SNAPSHOT.md` adalah inventaris dokumentasi, **bukan skrip pemulihan otomatis**.
- `supabase/legacy/schema-uat-baseline.sql` merupakan baseline UAT historis yang tidak mencerminkan keseluruhan skema aktif. Jangan jalankan pada database aktif.
- Migration yang saat ini tercatat di Supabase adalah `20261211045124_tahap7_pengawas_security`. Keberadaan objek yang tidak tercakup migration ini tidak berarti objek tersebut baru dibuat oleh migration tersebut.
- Sebelum membuat perubahan DDL, verifikasi skema dan migration aktif, tinjau SQL, siapkan ekspor/backup yang relevan, lalu lakukan post-check.
- Jangan menjalankan ulang baseline lama sebagai prosedur setup atau pemulihan.

## Alur perubahan
1. Kerjakan perubahan frontend/dokumentasi pada branch Preview atau branch kerja terpisah.
2. Periksa diff dan pastikan tidak ada perubahan tak terkait.
3. Uji sesuai ruang lingkup dan batasan data bersama.
4. Buat pull request ke `main` untuk perubahan yang sudah ditinjau.
5. Merge dan deploy Production hanya setelah pemeriksaan dan persetujuan yang diperlukan.

Jangan force-push, reset branch, atau menimpa `main` dengan seluruh branch Preview secara membabi buta.

## Batasan penting proyek
- Pertahankan satu proyek Supabase; jangan membuat backend Preview kedua.
- Absensi Harian tetap berbasis tanggal/hari, bukan diubah menjadi tabel mingguan.
- Jangan mengubah RLS, role, permission, trigger, function, atau schema tanpa kebutuhan yang terbukti dan persetujuan.
- Jangan menguji CRUD dengan data siswa aktif.
- Pertahankan UI yang sudah disetujui; perubahan desain harus berdasarkan instruksi baru.
- Perbarui Master Project Record setelah tahap pekerjaan selesai.
