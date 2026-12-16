# Google Apps Script MailApp — setup manual

Bridge ini hanya berjalan di bawah akun Google yang melakukan deployment. Tidak ada trigger, blast, atau pengiriman otomatis. Semua email laporan harus dipicu dari tombol Master Admin dan ditujukan satu alamat per permintaan.

## Keadaan saat ini
- Sumber `Code.gs` siap ditinjau.
- Belum dibuat di akun Google pengguna, belum diberi izin, dan belum di-deploy sebagai Web App.
- Sender yang diharapkan: `roni97676@gmail.com`.
- Gmail connector belum terhubung ke Supabase. Jangan mengaktifkan tombol kirim sampai konfigurasi berikut selesai dan diuji.

## Langkah setup pada akun pengirim
1. Login ke [Google Apps Script](https://script.google.com/) menggunakan `roni97676@gmail.com`.
2. Buat project baru, misalnya `Yoshida Gakkou Report Mailer`.
3. Ganti isi `Code.gs` dengan file pada folder ini.
4. Di **Project Settings → Script Properties**, tambahkan:
   - `YG_EXPECTED_SENDER_EMAIL` = `roni97676@gmail.com`
   - `YG_HMAC_SECRET` = secret acak minimal 32 byte. Buat nilainya sendiri. Jangan kirim melalui chat dan jangan simpan di GitHub.
   - `YG_ALLOWED_STORAGE_HOST` = `ptxdkdnmeorwzirhbtue.supabase.co` (host Storage Production yang diperbolehkan).
5. Pilih fungsi `authorizeMailApp` pada editor lalu tekan **Run**. Berikan izin pengiriman email kepada akun tersebut. Fungsi ini hanya membaca sisa kuota, tidak mengirim email.
6. Pilih **Deploy → New deployment → Web app**:
   - Execute as: **Me**
   - Who has access: pilih akses yang mengizinkan pemanggilan tanpa login Google (secara konsep Apps Script: **ANYONE_ANONYMOUS**). HMAC tetap wajib untuk setiap permintaan. Bila opsi tanpa login tidak tersedia di akun, hentikan di sini; endpoint server-ke-server tidak dapat memanggil deployment yang mensyaratkan login.
7. Deploy, salin URL Web App yang berakhiran `/exec`. Simpan URL secara rahasia. Jika Google menampilkan opsi akses **Anyone**, gunakan hanya bila tersedia dan diizinkan oleh akun; endpoint tetap hanya menerima HMAC yang valid. Web App harus **Execute as Me** agar MailApp memakai kuota akun pengirim.

## Konfigurasi server
Sebelum tombol kirim diaktifkan, masukkan URL Web App dan HMAC secret yang sama ke Supabase Edge Function secrets:
- `REPORT_MAIL_BRIDGE_URL`
- `REPORT_MAIL_BRIDGE_HMAC_SECRET`

Jangan masukkan secret ke JavaScript website, HTML, localStorage, issue, atau repository. Tool koneksi Supabase yang tersedia di sesi ini tidak menyediakan operasi pengelolaan Edge Function secrets; konfigurasi tersebut harus dilakukan pemilik project melalui Supabase Dashboard.

## Kontrak request bertanda tangan
Supabase akan mengirim POST JSON ke Web App dalam envelope:
```json
{
  "ts": "unix-seconds",
  "nonce": "random-unique-id",
  "body": "{...canonical-payload-json...}",
  "signature": "hex-hmac-sha256"
}
```
Signature adalah HMAC-SHA256 dari string `ts + "." + nonce + "." + body`, menggunakan shared secret. Apps Script memeriksa umur tanda tangan (maksimal 5 menit), nonce (10 menit), akun pemilik, dan delivery ID. Untuk laporan, Apps Script mengunduh PDF dari signed URL private Supabase Storage; URL harus berasal dari host yang ditetapkan.

Payload setelah diverifikasi:
- `{ "action": "ping" }` — cek identitas sender dan sisa kuota.
- `{ "action": "test", "deliveryId": "uuid", "to": "roni97676@gmail.com" }` — tes tanpa data siswa atau lampiran.
- `{ "action": "send", "deliveryId": "uuid", "to": "...", "subject": "...", "body": "...", "filename": "...pdf", "pdfUrl": "https://.../storage/v1/object/sign/..." }` — satu penerima, satu PDF. Apps Script mengambil file PDF dari signed URL private; browser tidak mengirim PDF/base64.

Apps Script menggunakan MailApp, yang hanya mengirim email dan tidak dapat membaca inbox Gmail. Content Service mengalihkan respons ke URL satu kali pada `script.googleusercontent.com`; server pemanggil wajib mengikuti redirect.

## Pengamanan dan batas Gmail
- Endpoint publik hanya menerima envelope HMAC yang valid. Timestamp dan nonce mencegah replay request.
- Delivery ID ditandai `sending` sebelum mengirim; ID `sent` tidak dapat dikirim ulang. Status `sending` yang tidak pasti perlu dicek manual pada folder Sent sebelum retry.
- Tes email hanya menuju akun sender yang diotorisasi.
- MailApp memeriksa kuota sebelum mengirim.
- Batas resmi Apps Script saat ini: akun Gmail konsumen 100 penerima per hari; maksimum 50 penerima per pesan; total lampiran 25 MB per pesan; runtime 6 menit per eksekusi. Kuota dapat berubah.
- Pengiriman ke setiap penerima dilakukan sebagai satu delivery terpisah agar keberhasilan/kegagalan dapat dicatat independen.
- Lampiran PDF di sisi Apps Script dibatasi 25 MB.

Catatan implementasi: versi awal Code.gs meminta `pdfBase64` sekaligus `pdfUrl`, sedangkan backend hanya mengirim `pdfUrl`. Ini sudah diperbaiki di source Preview; setelah pembaruan ini, salin ulang Code.gs terbaru sebelum deploy Apps Script.

Sumber resmi:
- MailApp: https://developers.google.com/apps-script/reference/mail/mail-app
- Quotas: https://developers.google.com/apps-script/guides/services/quotas
- Web Apps: https://developers.google.com/apps-script/guides/web
- Content Service redirects: https://developers.google.com/apps-script/guides/content
