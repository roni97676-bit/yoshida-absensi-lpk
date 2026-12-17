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

## Deployment and source status — 17 December 2026

- Deployed Supabase function: version 1, status ACTIVE, JWT verification required.
- The active deployed source was compared with `main` at commit `4d16a82ff22cd219c1f09b13ba4efac1d24b91c2`. They are not identical. The repository source contains Stage 7 type-safety and PDF response-buffer adjustments that are not present in the deployed version.
- Commit `4d16a82ff22cd219c1f09b13ba4efac1d24b91c2` added test/type-check support and did not deploy Edge Functions. Do not assume the GitHub file is already running in Supabase.
- The Production frontend uses the active `report-preview` endpoint. Browser/PDF visual UAT was completed on 17 December 2026: the Production report preview and print-to-PDF output were verified, including a two-page report.
- Preview and Production use the same Supabase project. Do not create another project or treat Cloudflare Preview as a separate database.
- Do not deploy this function solely because the frontend changed. Review the source diff and run tests before a separately approved deployment.
