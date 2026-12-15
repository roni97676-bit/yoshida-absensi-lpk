# Edge Function: report-preview

Endpoint ini menyiapkan pratinjau PDF laporan dari data Supabase pada sisi server.

## HTTP contract

- Method: POST
- Path after deployment: /functions/v1/report-preview
- JWT: wajib; function juga memvalidasi token dengan Supabase Auth.
- Authorization: hanya profil aktif dengan app_users.is_master = true.
- Response sukses: application/pdf.
- Response gagal: JSON { "error": "..." }.

Contoh body:

```json
{
  "reportType": "nilai",
  "batchId": "ID_BATCH",
  "classId": "ID_KELAS",
  "periodType": "month",
  "month": "2026-12",
  "weekIndex": 0,
  "from": "",
  "to": "",
  "gradeType": "all",
  "search": ""
}
```

periodType menerima month, twoWeeks, batch, all, atau range. Untuk twoWeeks, weekIndex memakai indeks periode 14 hari yang sama dengan fungsi pk/pl di index.html. Untuk range, from dan to harus YYYY-MM-DD. batchId dan classId boleh berupa string kosong.

## Read-only behavior

Function hanya membaca app_docs, app_users, dan yg_discipline_weekly_scores. Function tidak mengubah data, mengirim email, membuat storage bucket, atau menulis file ke database.

PDF menggunakan nilai dan filter yang sama dengan Rekap Laporan: status H/I/S/A/L, kategori akademik, filter jenis penilaian, rata-rata dan predikat, rata-rata disiplin mingguan yang mengecualikan minggu libur penuh, serta nama sensei penanggung jawab.

Batas pratinjau: maksimal 2.000 siswa per permintaan dan 50.000 baris per sumber data. Filter yang lebih sempit dianjurkan untuk laporan besar.

## Validation

Jalankan pada lingkungan Deno lokal sebelum deployment:

```sh
deno test supabase/functions/report-preview/index_test.ts
deno check supabase/functions/report-preview/index.ts
```

Function belum di-deploy ke proyek Supabase aktif. Preview website dan Production saat ini masih menggunakan proyek Supabase yang sama; jangan deploy endpoint atau menerapkan migration ke proyek aktif tanpa database preview yang terisolasi dan persetujuan perubahan.
