/**
 * LPK Yoshida Gakkou — manual report mail bridge.
 *
 * Deploy as a Web App that executes as the owner of this script.
 * Do not put the HMAC secret in source code.
 *
 * Script Properties required:
 *   YG_HMAC_SECRET          - high-entropy shared secret (32+ random bytes)
 *   YG_EXPECTED_SENDER_EMAIL - exact account, e.g. roni97676@gmail.com
 */

const YG = Object.freeze({
  MAX_PDF_BYTES: 25 * 1024 * 1024,
  MAX_CLOCK_SKEW_SECONDS: 300,
  NONCE_TTL_SECONDS: 600,
  MAX_REQUEST_CHARS: 38 * 1024 * 1024,
  FROM_NAME: 'LPK Yoshida Gakkou',
});

function doGet() {
  return jsonOutput_({
    ok: true,
    service: 'yoshida-report-mail-bridge',
    message: 'Endpoint aktif. Gunakan POST yang ditandatangani dari server laporan.',
  });
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents ? String(e.postData.contents) : '';
    if (!raw || raw.length > YG.MAX_REQUEST_CHARS) {
      return jsonOutput_({ ok: false, error: 'Ukuran permintaan kosong atau melebihi batas.' });
    }

    const envelope = JSON.parse(raw);
    const ts = String(envelope.ts || '');
    const nonce = String(envelope.nonce || '');
    const body = String(envelope.body || '');
    const signature = String(envelope.signature || '');
    const secret = scriptProperty_('YG_HMAC_SECRET');

    if (!/^\d{10}$/.test(ts) || !/^[a-f0-9-]{24,64}$/i.test(nonce) ||
        !body || !/^[a-f0-9]{64}$/i.test(signature)) {
      return jsonOutput_({ ok: false, error: 'Envelope autentikasi tidak valid.' });
    }

    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - Number(ts)) > YG.MAX_CLOCK_SKEW_SECONDS) {
      return jsonOutput_({ ok: false, error: 'Permintaan sudah kedaluwarsa.' });
    }

    const signedText = ts + '.' + nonce + '.' + body;
    const expected = bytesToHex_(
      Utilities.computeHmacSha256Signature(signedText, secret, Utilities.Charset.UTF_8)
    );
    if (!constantTimeEqual_(expected, signature.toLowerCase())) {
      return jsonOutput_({ ok: false, error: 'Tanda tangan permintaan tidak cocok.' });
    }

    // A short script lock makes nonce checks atomic across concurrent requests.
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(5000)) {
      return jsonOutput_({ ok: false, error: 'Layanan sedang sibuk. Coba lagi.' });
    }
    try {
      const cache = CacheService.getScriptCache();
      const nonceKey = 'yg-nonce:' + nonce;
      if (cache.get(nonceKey)) {
        return jsonOutput_({ ok: false, error: 'Permintaan duplikat ditolak.' });
      }
      cache.put(nonceKey, '1', YG.NONCE_TTL_SECONDS);
    } finally {
      lock.releaseLock();
    }

    const payload = JSON.parse(body);
    return processPayload_(payload);
  } catch (err) {
    console.error('Report mail bridge error: ' + safeError_(err));
    return jsonOutput_({ ok: false, error: safeError_(err) });
  }
}

/**
 * Run once manually from the Apps Script editor using the intended sender account.
 * This prompts the owner to authorize the MailApp send scope before web app use.
 */
function authorizeMailApp() {
  const sender = assertSender_();
  const allowedHost = scriptProperty_('YG_ALLOWED_STORAGE_HOST');
  const probe = UrlFetchApp.fetch('https://' + allowedHost + '/auth/v1/health', { muteHttpExceptions: true });
  const remaining = MailApp.getRemainingDailyQuota();
  console.log('Authorized sender: ' + sender + '; remaining recipient quota: ' + remaining);
  return { sender: sender, remainingDailyQuota: remaining };
}

function processPayload_(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Payload tidak valid.');
  }
  const sender = assertSender_();
  const action = String(payload.action || '');

  if (action === 'ping') {
    return jsonOutput_({
      ok: true,
      sender: sender,
      remainingDailyQuota: MailApp.getRemainingDailyQuota(),
    });
  }

  if (action !== 'test' && action !== 'send') {
    throw new Error('Aksi tidak dikenal.');
  }

  const deliveryId = String(payload.deliveryId || '');
  if (!/^[0-9a-f-]{32,36}$/i.test(deliveryId)) {
    throw new Error('ID pengiriman tidak valid.');
  }

  const recipient = normalizeEmail_(payload.to);
  if (action === 'test' && recipient !== sender) {
    throw new Error('Email tes hanya boleh dikirim ke akun pengirim yang diotorisasi.');
  }

  let subject, bodyText, attachments = [];
  if (action === 'test') {
    subject = 'Tes koneksi laporan LPK Yoshida Gakkou';
    bodyText = [
      'Ini adalah email tes koneksi dari sistem Pengiriman Laporan LPK Yoshida Gakkou.',
      '',
      'Tidak ada data siswa atau laporan yang dilampirkan.',
      'Waktu tes: ' + new Date().toISOString(),
    ].join('\n');
  } else {
    subject = cleanMailText_(payload.subject, 180);
    bodyText = cleanMailText_(payload.body, 4000);
    if (!subject || !bodyText) throw new Error('Subjek dan isi email wajib tersedia.');

    const filename = cleanFilename_(payload.filename);
    const mimeType = String(payload.mimeType || '');
    const base64 = String(payload.pdfBase64 || '');
    if (mimeType !== 'application/pdf' || !base64) {
      throw new Error('Lampiran harus berupa PDF.');
    }
    if (base64.length > Math.ceil(YG.MAX_PDF_BYTES * 4 / 3) + 8) {
      throw new Error('Lampiran PDF melebihi batas 25 MB.');
    }

    const bytes = Utilities.base64Decode(base64);
    if (!bytes.length || bytes.length > YG.MAX_PDF_BYTES) {
      throw new Error('Ukuran PDF kosong atau melebihi batas 25 MB.');
    }
    const pdfUrl = validatePdfUrl_(payload.pdfUrl);
    const pdfResponse = UrlFetchApp.fetch(pdfUrl, { method: 'get', muteHttpExceptions: true, followRedirects: true });
    if (pdfResponse.getResponseCode() !== 200) {
      throw new Error('Server penyimpanan PDF mengembalikan HTTP ' + pdfResponse.getResponseCode() + '.');
    }
    const pdfBlob = pdfResponse.getBlob().setName(filename);
    const pdfBytes = pdfBlob.getBytes();
    if (!pdfBytes.length || pdfBytes.length > YG.MAX_PDF_BYTES) {
      throw new Error('Ukuran PDF kosong atau melebihi batas 25 MB.');
    }
    if (pdfBytes[0] !== 37 || pdfBytes[1] !== 80 || pdfBytes[2] !== 68 || pdfBytes[3] !== 70 || pdfBytes[4] !== 45) {
      throw new Error('File yang diunduh bukan PDF yang valid.');
    }
    attachments = [pdfBlob];
  }

  // A delivery ID is a stable idempotency key. "sending" is deliberately
  // retained as uncertain if the script is interrupted after MailApp accepts
  // the message but before the final state is stored; never auto-send it again.
  const properties = PropertiesService.getScriptProperties();
  const stateKey = 'YG_DELIVERY_' + deliveryId.replace(/-/g, '').toUpperCase();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error('Layanan sedang sibuk. Coba lagi.');
  try {
    pruneOldDeliveryStates_(properties);
    const previous = properties.getProperty(stateKey);
    if (previous && previous.indexOf('sent:') === 0) {
      return jsonOutput_({ ok: true, alreadySent: true, deliveryId: deliveryId });
    }
    if (previous && previous.indexOf('sending:') === 0) {
      return jsonOutput_({
        ok: false,
        uncertain: true,
        deliveryId: deliveryId,
        error: 'Status pengiriman belum dapat dipastikan. Periksa kotak terkirim sebelum mencoba ulang.',
      });
    }
    properties.setProperty(stateKey, 'sending:' + new Date().toISOString());
  } finally {
    lock.releaseLock();
  }

  try {
    if (MailApp.getRemainingDailyQuota() < 1) {
      throw new Error('Kuota email harian Gmail sudah habis.');
    }
    MailApp.sendEmail({
      to: recipient,
      subject: subject,
      body: bodyText,
      name: YG.FROM_NAME,
      attachments: attachments,
    });
    properties.setProperty(stateKey, 'sent:' + new Date().toISOString());
    return jsonOutput_({
      ok: true,
      deliveryId: deliveryId,
      recipient: recipient,
      sender: sender,
      remainingDailyQuota: MailApp.getRemainingDailyQuota(),
    });
  } catch (err) {
    // Failed is retryable only after this explicit error response. If the
    // execution was terminated, the "sending" marker prevents blind retries.
    properties.setProperty(stateKey, 'failed:' + new Date().toISOString() + ':' + safeError_(err).slice(0, 300));
    throw err;
  }
}

function pruneOldDeliveryStates_(properties) {
  const all = properties.getProperties();
  const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
  Object.keys(all).forEach(key => {
    if (key.indexOf('YG_DELIVERY_') !== 0) return;
    const value = String(all[key] || '');
    const match = value.match(/^(sent|failed):(.*)$/);
    if (!match) return;
    const time = Date.parse(match[2].split(':').slice(0, 2).join(':'));
    if (Number.isFinite(time) && time < cutoff) properties.deleteProperty(key);
  });
}

function assertSender_() {
  const expected = normalizeEmail_(scriptProperty_('YG_EXPECTED_SENDER_EMAIL'));
  const actual = normalizeEmail_(Session.getEffectiveUser().getEmail());
  if (!actual || actual !== expected) {
    throw new Error('Akun pemilik Apps Script tidak cocok dengan alamat pengirim yang disetujui.');
  }
  return actual;
}

function scriptProperty_(key) {
  const value = PropertiesService.getScriptProperties().getProperty(key);
  if (!value) throw new Error('Script Property ' + key + ' belum diatur.');
  return value;
}

function normalizeEmail_(value) {
  const email = String(value || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new Error('Format alamat email tidak valid.');
  }
  return email;
}

function cleanMailText_(value, maxLength) {
  return String(value || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, maxLength);
}

function validatePdfUrl_(value) {
  const url = String(value || '');
  const allowedHost = scriptProperty_('YG_ALLOWED_STORAGE_HOST').toLowerCase();
  const match = url.match(/^https:\/\/([^/?#]+)\//i);
  if (!match || match[1].toLowerCase() !== allowedHost) {
    throw new Error('URL PDF bukan berasal dari host penyimpanan LPK yang diizinkan.');
  }
  if (!url.includes('/storage/v1/object/sign/')) {
    throw new Error('URL PDF tidak memiliki format signed private storage.');
  }
  return url;
}

function cleanFilename_(value) {
  const name = String(value || 'Laporan-Yoshida.pdf').replace(/[^\w.-]/g, '-').slice(0, 100);
  return name.toLowerCase().endsWith('.pdf') ? name : name + '.pdf';
}

function bytesToHex_(bytes) {
  return bytes.map(b => ('0' + ((b + 256) % 256).toString(16)).slice(-2)).join('');
}

function constantTimeEqual_(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function safeError_(err) {
  return String(err && err.message ? err.message : err || 'Kesalahan tidak diketahui').slice(0, 500);
}

function jsonOutput_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
