# Revisi Tahap 19 — Penomoran Ulang NIS

## Tujuan
Mengganti NIS 219 siswa berdasarkan urutan Batch tanpa menghapus atau membuat ulang profil siswa maupun riwayatnya. Setiap siswa memiliki UUID permanen `student_id`; NIS adalah nomor yang dapat berubah.

## Pemetaan yang sudah diverifikasi
Batch 1–11 mengikuti `sourcePdfRow` pada PDF, urut naik. Batch 12 tidak mempunyai nomor baris PDF sehingga urutannya mempertahankan NIS lama secara naik. Ini menjaga urutan yang sekarang sudah melekat pada daftar Batch tersebut.

| Batch | Jumlah siswa | Rentang NIS baru |
|---|---:|---|
| 1 | 7 | YG0001–YG0007 |
| 2 | 6 | YG0008–YG0013 |
| 3 | 7 | YG0014–YG0020 |
| 4 | 10 | YG0021–YG0030 |
| 5 | 9 | YG0031–YG0039 |
| 6 | 6 | YG0040–YG0045 |
| 7 | 16 | YG0046–YG0061 |
| 8 | 45 | YG0062–YG0106 |
| 9 | 37 | YG0107–YG0143 |
| 10 | 23 | YG0144–YG0166 |
| 11 | 25 | YG0167–YG0191 |
| 12 | 28 | YG0192–YG0219 |

Total 219 siswa. Hasil audit memastikan Batch 1–11 memiliki 191 nomor baris PDF unik dan berurutan dari 1 sampai 191. Semua siswa memiliki Batch; 39 siswa yang tidak mempunyai kelas tetap dapat dipetakan.

## Data yang dipertahankan
Audit sebelum migrasi menemukan:
- 219 profil siswa.
- 458 catatan absensi.
- 348 catatan nilai akademik.
- 26 nilai kedisiplinan.
- 69 riwayat perubahan nilai kedisiplinan.
- 58 nilai kedisiplinan mingguan.
- 1 catatan siswa.
- 915 dokumen audit.

NIS pada seluruh 458 absensi, 348 nilai, dan empat tabel riwayat memiliki pasangan profil yang cocok. Tidak ditemukan referensi kosong atau yatim dalam tabel-tabel tersebut.

## Cara migrasi
1. Validasi seluruh roster dan jumlah per Batch. Migrasi berhenti jika data berubah, PDF row hilang/duplikat, atau relasi riwayat tidak cocok.
2. Buat UUID permanen untuk setiap profil dan simpan pasangan NIS lama di tabel riwayat privat.
3. Pasangkan UUID pada seluruh catatan absensi, nilai, kedisiplinan, dan catatan siswa.
4. Pindahkan NIS sementara ke rentang YG9001 dan seterusnya agar tidak terjadi tabrakan primary key.
5. Ganti semua NIS dengan YG0001–YG0219. ID dokumen absensi `tanggal_NIS` juga diperbarui.
6. Simpan NIS lama sebagai riwayat nonaktif dan NIS baru sebagai NIS aktif.
7. Tambahkan trigger agar penulisan riwayat baru otomatis membawa UUID yang benar.
8. Pembuatan dan import siswa baru memakai allocator NIS berurutan. Setelah migrasi, nomor berikutnya adalah YG0229, karena rentang NIS lama berakhir di YG0228 dan nomor yang pernah dipakai tidak digunakan ulang. Penambahan di masa depan menggunakan nomor global berikutnya, tidak menyisipkan ulang siswa lama ke urutan Batch.

Dokumen audit lama sengaja tidak diubah karena merupakan catatan historis saat NIS lama masih berlaku.

## Urutan rilis
- Ambil backup database sebelum penerapan.
- Terapkan migrasi SQL dan pastikan post-check lulus.
- Deploy frontend dan adapter dari branch yang sama.
- Uji login Master Admin dan Sensei, profil siswa, absensi lama, nilai akademik, kedisiplinan, catatan siswa, tambah siswa, import, export, dan Realtime.
- Jangan merge atau deploy produksi sebelum seluruh langkah dan pengujian disetujui.

## Batasan pengujian saat ini
Branch berisi perubahan frontend, adapter, dan migrasi SQL. Migrasi belum dijalankan pada database produksi. Preview website tidak dijalankan terhadap database produksi karena branch ini membutuhkan kolom dan RPC baru yang belum dipasang di sana. Pemeriksaan JavaScript statis dilakukan; uji database dan end-to-end harus dilakukan pada database staging/clone sebelum rilis.

## Pemulihan
Jika preflight gagal, migrasi harus dihentikan tanpa perubahan data. Sebelum rilis produksi, wajib tersedia backup yang dapat dipulihkan. Setelah migrasi berhasil diterapkan, jangan membalik NIS secara manual; lakukan pemulihan melalui backup atau migrasi pemulihan yang diuji secara terpisah.
