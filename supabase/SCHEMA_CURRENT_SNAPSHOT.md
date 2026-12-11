# Inventaris Skema Supabase Aktif — Yoshida Gakkou

**Tanggal inspeksi:** 11 Desember 2026  
**Sumber:** katalog PostgreSQL proyek Supabase aktif, dibaca dengan query SELECT saja.  
**Versi PostgreSQL:** 17.12  
**Tujuan:** dokumentasi kondisi aktual untuk audit dan perencanaan. Dokumen ini bukan skrip restore atau migration.

## 1. Ringkasan

| Objek | Jumlah |
|---|---:|
| Tabel pada schema `public` | 5 |
| Index pada schema `public` | 15 |
| Policy RLS pada schema `public` | 8 |
| Fungsi pada schema `public` | 16 |
| Trigger pada tabel `public` | 4 |
| Migration tercatat di Supabase | 1 |

Semua lima tabel `public` yang diperiksa mengaktifkan RLS.

## 2. Tabel dan kolom

### `public.app_users`
- Kolom: `id uuid`, `email text`, `phone text`, `name text`, `role text`, `perms jsonb`, `active boolean`, `created_at timestamptz`, `updated_at timestamptz`, `is_master boolean`.
- Primary key: `(id)`.
- Foreign key: `id` → `auth.users(id)` dengan `ON DELETE CASCADE`.
- Constraint tambahan: email unik; role dibatasi ke `admin`, `pengawas`, `sensei`, `tester`; constraint `app_users_admin_master_only_check` memastikan role `admin` hanya untuk Master dan Master harus ber-role `admin`.

### `public.app_docs`
- Kolom: `collection text`, `id text`, `data jsonb`, `updated_at timestamptz`.
- Primary key: `(collection, id)`.
- Digunakan sebagai penyimpanan collection aplikasi, termasuk data siswa, kelas, batch, absensi, nilai, kalender, presence, dan audit.

### `public.yg_discipline_scores`
- Kolom: `nis text`, `score smallint`, `updated_at timestamptz`, `updated_by uuid`, `updated_by_name text`.
- Primary key: `(nis)`.
- Constraint nilai: 1–10.
- Foreign key: `updated_by` → `auth.users(id)`.

### `public.yg_discipline_history`
- Kolom: `id bigint GENERATED ALWAYS AS IDENTITY`, `nis text`, `old_score smallint`, `new_score smallint`, `changed_at timestamptz`, `changed_by uuid`, `changed_by_name text`, `source text`, `week_start date`.
- Primary key: `(id)`.
- Constraint nilai lama/baru: 1–10; `source` dibatasi ke `manual` atau `migration`.
- Foreign key: `changed_by` → `auth.users(id)`.

### `public.yg_discipline_weekly_scores`
- Kolom: `nis text`, `week_start date`, `score smallint`, `updated_at timestamptz`, `updated_by uuid`, `updated_by_name text`.
- Primary key: `(nis, week_start)`.
- Constraint: `week_start` harus Senin; nilai 1–10.
- Foreign key: `updated_by` → `auth.users(id)`.

## 3. Index

| Tabel | Index | Definisi ringkas |
|---|---|---|
| `app_docs` | `app_docs_pkey` | UNIQUE `(collection, id)` |
| `app_docs` | `app_docs_collection_idx` | `(collection)` |
| `app_users` | `app_users_pkey` | UNIQUE `(id)` |
| `app_users` | `app_users_email_key` | UNIQUE `(email)` |
| `app_users` | `app_users_single_master_idx` | UNIQUE partial `(is_master)` WHERE `is_master = true` |
| `app_users` | `app_users_single_master_uidx` | UNIQUE partial `(is_master)` WHERE `is_master IS TRUE` |
| `yg_discipline_scores` | `yg_discipline_scores_pkey` | UNIQUE `(nis)` |
| `yg_discipline_scores` | `yg_discipline_scores_updated_by_idx` | `(updated_by)` |
| `yg_discipline_history` | `yg_discipline_history_pkey` | UNIQUE `(id)` |
| `yg_discipline_history` | `yg_discipline_history_changed_by_idx` | `(changed_by)` |
| `yg_discipline_history` | `yg_discipline_history_nis_changed_idx` | `(nis, changed_at DESC, id DESC)` |
| `yg_discipline_history` | `yg_discipline_history_nis_week_idx` | `(nis, week_start, changed_at DESC)` |
| `yg_discipline_weekly_scores` | `yg_discipline_weekly_scores_pkey` | UNIQUE `(nis, week_start)` |
| `yg_discipline_weekly_scores` | `yg_discipline_weekly_nis_week_idx` | `(nis, week_start)` |
| `yg_discipline_weekly_scores` | `yg_discipline_weekly_scores_updated_by_idx` | `(updated_by)` |

**Catatan audit:** `app_users_single_master_idx` dan `app_users_single_master_uidx` mempunyai definisi yang ekuivalen pada hasil katalog. Jangan menghapus salah satunya sebelum memeriksa dependensi dan memastikan index yang benar-benar digunakan. Supabase Advisor juga menandai empat index sebagai belum digunakan pada saat inspeksi: `yg_discipline_history_changed_by_idx`, `yg_discipline_history_nis_week_idx`, `yg_discipline_scores_updated_by_idx`, dan `yg_discipline_weekly_scores_updated_by_idx`. Status tersebut bukan instruksi penghapusan.

## 4. RLS policies

| Tabel | Policy | Perintah |
|---|---|---|
| `app_docs` | `active users read app docs` | SELECT |
| `app_docs` | `active users insert shared docs` | INSERT |
| `app_docs` | `active users update shared docs` | UPDATE |
| `app_docs` | `active users delete shared docs` | DELETE |
| `app_users` | `users can read own profile and admins can read directory` | SELECT |
| `yg_discipline_scores` | `yg_discipline_scores_read` | SELECT |
| `yg_discipline_history` | `yg_discipline_history_read` | SELECT |
| `yg_discipline_weekly_scores` | `yg_discipline_weekly_read` | SELECT |

Semua policy yang tercatat ditujukan ke role `authenticated`. Kondisi `USING` dan `WITH CHECK` lengkap untuk `app_docs` INSERT/UPDATE/DELETE dan perlu dibaca dari database sebelum ada perubahan akses. Jangan menganggap tabel hanya memiliki policy yang tertulis pada migration terakhir.

## 5. Trigger

| Tabel | Trigger | Waktu/peristiwa | Fungsi |
|---|---|---|---|
| `app_docs` | `yg_cleanup_discipline_after_student_delete` | AFTER DELETE | `yg_cleanup_discipline_on_student_delete()` |
| `app_users` | `yg_prevent_master_delete` | BEFORE DELETE | `yg_prevent_master_delete()` |
| `app_users` | `yg_protect_master_account` | BEFORE UPDATE | `yg_protect_master_account()` |
| `app_users` | `yg_protect_master_flag` | BEFORE UPDATE | `yg_protect_master_flag()` |

## 6. Fungsi

Fungsi yang ditemukan pada schema `public`:

- `rls_auto_enable()` — event trigger untuk mengaktifkan RLS pada tabel baru di schema `public`.
- `yg_can_manage_students()` — pemeriksaan hak pengelolaan siswa.
- `yg_cleanup_discipline_on_student_delete()` — membersihkan data disiplin saat record siswa dihapus.
- `yg_delete_students_with_history(text[])` — penghapusan siswa beserta data terkait.
- `yg_discipline_can_access_student(text)` — pemeriksaan akses siswa untuk fungsi disiplin.
- `yg_discipline_is_master()` — pemeriksaan Master Admin untuk modul disiplin.
- `yg_is_active()` — pemeriksaan profil aktif.
- `yg_is_admin()` — pemeriksaan Master Admin aktif.
- `yg_is_pengawas()` — pemeriksaan role Pengawas aktif.
- `yg_lock_class_sensei_assignment()` — validasi penugasan Sensei pada kelas.
- `yg_mark_class_sensei_assignment_locked()` — penguncian penugasan Sensei setelah aktivitas terkait.
- `yg_prevent_master_delete()` — trigger guard penghapusan Master.
- `yg_protect_master_account()` — trigger guard role/status Master.
- `yg_protect_master_flag()` — trigger guard perubahan flag Master.
- `yg_set_discipline_score(text, integer)` — wrapper simpan nilai disiplin minggu berjalan.
- `yg_set_discipline_score(text, integer, date)` — simpan nilai disiplin untuk minggu yang dipilih.

Beberapa fungsi berstatus `SECURITY DEFINER`. Jangan mengubah `EXECUTE`, `search_path`, atau isi fungsi tanpa audit fungsi/pemanggil dan uji pascaperubahan. Daftar ini merupakan inventaris nama/signature, bukan pengganti definisi fungsi lengkap.

## 7. Grants yang teramati

- `authenticated` memiliki SELECT pada `app_users` dan SELECT/INSERT/UPDATE/DELETE pada `app_docs`; RLS membatasi baris dan operasi.
- `authenticated` memiliki SELECT pada tiga tabel disiplin.
- `anon` tidak tercatat memiliki grant tabel pada lima tabel tersebut.
- `service_role` memiliki grant operasional pada tabel sesuai kebutuhan server.
- Pada `yg_discipline_weekly_scores`, privilege `TRUNCATE`, `TRIGGER`, dan `REFERENCES` telah dicabut dari `anon` dan `authenticated`.

## 8. Migration history

Pada saat pemeriksaan, Supabase migration history hanya mengembalikan satu entri:

- `20261211045124_tahap7_pengawas_security`

Migration ini merekam perubahan Tahap 7. Tidak semua objek yang saat ini ada dapat ditelusuri ke migration history yang tersedia. Karena itu, migration history yang hanya berisi satu entri **tidak boleh dianggap sebagai riwayat lengkap pembentukan database**.

## 9. Batasan dan prosedur perubahan

1. Dokumen ini adalah snapshot inventaris baca-saja, bukan skrip DDL siap jalan atau backup data.
2. Jangan menjalankan `supabase/legacy/schema-uat-baseline.sql` pada database aktif.
3. Sebelum perubahan schema, ambil backup/ekspor yang relevan, tinjau SQL, dokumentasikan migration, dan jalankan post-check.
4. Preview Cloudflare dan Production berbagi database Supabase yang sama. Jangan menguji operasi tulis/hapus pada data siswa aktif.
5. Jangan menghapus index hanya berdasarkan status `unused`; periksa workload, query plan, dan statistik dalam rentang waktu yang representatif.
6. Perbarui snapshot ini setelah perubahan schema yang telah disetujui dan diverifikasi.

## 10. Audit performa awal — 11 Desember 2026

- `public.app_docs`: sekitar 806 baris estimasi statistik, total ukuran sekitar 640 kB; 66.812 index scans dan 215 sequential scans tercatat saat inspeksi.
- `public.app_users`: sekitar 5 baris estimasi statistik, ukuran sekitar 80 kB; jumlah sequential scans tinggi (309.546), tetapi tabel sangat kecil. Jangan mengoptimasi tanpa mengukur biaya query aktual.
- Tiga tabel disiplin masih kecil (perkiraan 12, 20, dan 14 baris); statistik penggunaan index dapat berubah setelah reset statistik atau workload baru.
- Adapter `supabase-adapter.js` mengambil semua baris untuk sebuah collection `app_docs`, lalu melakukan sorting dan penerapan `limit` di JavaScript. Dengan demikian `.orderBy()` dan `.limit()` pada adapter saat ini tidak membatasi data yang dikirim dari PostgreSQL. Realtime refresh juga menjalankan ulang pembacaan collection penuh.
- Di `index.html`, collection `audit` meminta `orderBy('at','desc').limit(100)`, tetapi batas 100 diterapkan di sisi browser oleh adapter, bukan di query SQL.

**Rekomendasi tahap berikutnya:** rancang pagination/filter/order server-side untuk collection yang tumbuh besar, dimulai dari audit log dan collection dengan pembacaan paling sering. Perubahan adapter harus memelihara format snapshot yang dipakai UI dan diuji di branch Preview; jangan langsung mengubah backend atau melakukan operasi tulis.

