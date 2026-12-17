import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.95.0';

const BUCKET = 'yg-report-pdfs';
const MAX_PDF_BYTES = 25 * 1024 * 1024;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REPORT_TYPES = ['abs', 'nilai', 'gab'];
const PERIOD_TYPES = ['month', 'twoWeeks', 'batch', 'all', 'range'];
const GRADE_TYPES = ['Ujian', 'Tugas', 'Harian', 'Praktik'];

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function cors(req: Request) {
  const origin = req.headers.get('Origin') || '';
  const allowed = /^https:\/\/([a-z0-9-]+\.)?yoshida-absensi-lpk\.pages\.dev$/i.test(origin);
  return {
    ...(allowed ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' } : {}),
    'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Cache-Control': 'no-store',
  };
}
function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });
}
function envKey(value: string | undefined, legacy: string | undefined) {
  if (value) {
    try { const obj = JSON.parse(value); if (obj.default) return obj.default; } catch {}
    if (!value.trim().startsWith('{')) return value;
  }
  return legacy || '';
}
export function normalizeEmail(value: unknown) {
  const email = String(value || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) throw new Error('Alamat email tidak valid.');
  return email;
}
function bridgeConfig() {
  const url = Deno.env.get('REPORT_MAIL_BRIDGE_URL') || '';
  const secret = Deno.env.get('REPORT_MAIL_BRIDGE_HMAC_SECRET') || '';
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(url) || secret.length < 32) {
    throw new Error('Konektor Gmail belum dikonfigurasi. Isi REPORT_MAIL_BRIDGE_URL dan REPORT_MAIL_BRIDGE_HMAC_SECRET pada Supabase Function Secrets.');
  }
  return { url, secret };
}
function hex(bytes: Uint8Array) {
  return [...bytes].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function hmac(secret: string, text: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))));
}
async function callBridge(payload: Record<string, unknown>) {
  const { url, secret } = bridgeConfig();
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomUUID();
  const body = JSON.stringify(payload);
  const signature = await hmac(secret, ts + '.' + nonce + '.' + body);
  const envelope = JSON.stringify({ ts, nonce, body, signature });
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: envelope,
      redirect: 'follow',
      signal: AbortSignal.timeout(120000),
    });
  } catch (cause) {
    const error = new Error('Koneksi ke Apps Script terputus setelah permintaan dikirim; status email belum dapat dipastikan.');
    (error as Error & { uncertain?: boolean }).uncertain = true;
    throw error;
  }
  const text = await response.text();
  let result: Record<string, unknown>;
  try { result = JSON.parse(text); } catch {
    const error = new Error('Apps Script tidak mengembalikan JSON yang valid (HTTP ' + response.status + '). Status email belum dapat dipastikan; periksa folder Terkirim sebelum mengulang.');
    (error as Error & { uncertain?: boolean }).uncertain = true;
    throw error;
  }
  if (!response.ok || result.ok !== true) {
    const error = new Error(String(result.error || 'Pengiriman Gmail gagal.'));
    (error as Error & { uncertain?: boolean }).uncertain = result.uncertain === true;
    throw error;
  }
  return result;
}
async function ensureBucket(admin: SupabaseClient<any, 'public', any>) {
  const found = await admin.storage.getBucket(BUCKET);
  if (found.data) return;
  const created = await admin.storage.createBucket(BUCKET, {
    public: false,
    fileSizeLimit: MAX_PDF_BYTES,
    allowedMimeTypes: ['application/pdf'],
  });
  if (created.error && !/already exists|duplicate/i.test(created.error.message)) {
    const recheck = await admin.storage.getBucket(BUCKET);
    if (!recheck.data) throw new Error('Gagal menyiapkan penyimpanan PDF privat: ' + created.error.message);
  }
}
async function signedPdfUrl(admin: SupabaseClient<any, 'public', any>, path: string) {
  const result = await admin.storage.from(BUCKET).createSignedUrl(path, 1800);
  if (result.error || !result.data?.signedUrl) throw new Error('Gagal membuat tautan PDF privat: ' + (result.error?.message || 'URL tidak tersedia.'));
  const base = (Deno.env.get('SUPABASE_URL') || '').replace(/\/+$/, '');
  return result.data.signedUrl.startsWith('http') ? result.data.signedUrl : base + result.data.signedUrl;
}
function periodLabel(filters: ReturnType<typeof validateFilters>) {
  if (filters.periodType === 'month') return 'Bulan ' + filters.month;
  if (filters.periodType === 'twoWeeks') return 'Periode 2 minggu';
  if (filters.periodType === 'range') return 'Rentang ' + filters.from + ' s/d ' + filters.to;
  if (filters.periodType === 'batch') return filters.batchId ? 'Seluruh periode Batch terpilih' : 'Seluruh periode';
  return 'Keseluruhan';
}
function reportTitle(type: string) {
  return type === 'abs' ? 'Laporan Kehadiran' : type === 'nilai' ? 'Laporan Penilaian' : 'Laporan Kehadiran dan Penilaian';
}
export function validateFilters(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Filter laporan tidak valid.');
  const v = value as Record<string, unknown>;
  const reportType = String(v.reportType || '');
  const periodType = String(v.periodType || '');
  const gradeType = String(v.gradeType || 'all');
  if (!REPORT_TYPES.includes(reportType)) throw new Error('Jenis laporan tidak valid.');
  if (!PERIOD_TYPES.includes(periodType)) throw new Error('Jenis periode tidak valid.');
  if (!(gradeType === 'all' || GRADE_TYPES.includes(gradeType))) throw new Error('Jenis penilaian tidak valid.');

  const month = String(v.month || '');
  if (periodType === 'month' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error('Bulan harus menggunakan format YYYY-MM.');
  }

  const weekIndex = v.weekIndex === undefined ? 0 : Number(v.weekIndex);
  if (!Number.isSafeInteger(weekIndex) || Math.abs(weekIndex) > 100000) {
    throw new Error('Indeks periode dua minggu tidak valid.');
  }

  let from = String(v.from || ''), to = String(v.to || '');
  if (periodType === 'range') {
    if (!isValidIsoDate(from) || !isValidIsoDate(to)) {
      throw new Error('Rentang tanggal harus valid dengan format YYYY-MM-DD.');
    }
    if (from > to) [from, to] = [to, from];
    if ((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000 > 3660) {
      throw new Error('Rentang laporan maksimal 10 tahun.');
    }
  }

  const batchId = String(v.batchId || '').trim();
  const classId = String(v.classId || '').trim();
  const search = String(v.search || '').trim().toLocaleLowerCase('id');
  if (batchId.length > 160 || classId.length > 160 || search.length > 100) {
    throw new Error('Filter laporan terlalu panjang.');
  }

  return { reportType, batchId, classId, periodType, month, weekIndex, from, to, gradeType, search };
}
async function getAuth(req: Request) {
  const url = Deno.env.get('SUPABASE_URL') || '';
  const publishable = envKey(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS'), Deno.env.get('SUPABASE_ANON_KEY'));
  const secret = envKey(Deno.env.get('SUPABASE_SECRET_KEYS'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
  if (!url || !publishable || !secret) throw new Error('Konfigurasi Supabase server belum lengkap.');
  const match = (req.headers.get('Authorization') || '').match(/^Bearer\s+(.+)$/i);
  if (!match) throw new Response(JSON.stringify({ error: 'Sesi login tidak ditemukan.' }), { status: 401 });
  const auth = createClient(url, publishable, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error } = await auth.auth.getUser(match[1]);
  if (error || !user) throw new Response(JSON.stringify({ error: 'Sesi login tidak valid atau sudah berakhir.' }), { status: 401 });
  const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile, error: profileError } = await admin.from('app_users')
    .select('id,active,is_master').eq('id', user.id).maybeSingle();
  if (profileError || !profile || profile.is_master !== true || profile.active !== true) {
    throw new Response(JSON.stringify({ error: 'Akses ditolak: hanya Master Admin aktif.' }), { status: 403 });
  }
  return { admin, user, token: match[1], url, publishable };
}
async function processConnection(admin: SupabaseClient<any, 'public', any>) {
  const { data: settings, error } = await admin.from('yg_report_settings')
    .select('sender_email,sender_authorized').eq('singleton_id', 1).single();
  if (error || !settings) throw new Error('Pengaturan alamat pengirim belum tersedia.');
  const result = await callBridge({ action: 'ping' });
  const sender = normalizeEmail(result.sender);
  if (sender !== normalizeEmail(settings.sender_email)) {
    throw new Error('Akun Apps Script (' + sender + ') tidak cocok dengan akun pengirim yang disimpan (' + settings.sender_email + ').');
  }
  const update = await admin.from('yg_report_settings').update({
    sender_authorized: true,
    authorized_at: new Date().toISOString(),
    provider: 'google_apps_script',
    updated_at: new Date().toISOString(),
  }).eq('singleton_id', 1);
  if (update.error) throw new Error('Koneksi Gmail berhasil tetapi status pengirim gagal disimpan: ' + update.error.message);
  return { sender, remainingDailyQuota: Number(result.remainingDailyQuota || 0) };
}
async function processTest(admin: SupabaseClient<any, 'public', any>) {
  const { data: settings, error } = await admin.from('yg_report_settings')
    .select('sender_email,sender_authorized').eq('singleton_id', 1).single();
  if (error || !settings || settings.sender_authorized !== true) throw new Error('Periksa dan hubungkan Gmail terlebih dahulu.');
  const sender = normalizeEmail(settings.sender_email);
  const result = await callBridge({ action: 'test', deliveryId: crypto.randomUUID(), to: sender });
  return { sender, remainingDailyQuota: Number(result.remainingDailyQuota || 0) };
}
async function makeServerPdf(ctx: Awaited<ReturnType<typeof getAuth>>, filters: ReturnType<typeof validateFilters>) {
  const response = await fetch(ctx.url + '/functions/v1/report-preview', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': ctx.publishable,
      'Authorization': 'Bearer ' + ctx.token,
    },
    body: JSON.stringify(filters),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok) {
    let message = 'Server laporan gagal membuat PDF (HTTP ' + response.status + ').';
    try { const body = await response.json(); if (body?.error) message = body.error; } catch {}
    throw new Error(message);
  }
  if (!(response.headers.get('Content-Type') || '').toLowerCase().includes('application/pdf')) {
    throw new Error('Renderer laporan tidak mengembalikan PDF.');
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_PDF_BYTES) throw new Error('Ukuran PDF kosong atau melebihi batas 25 MB.');
  return { bytes, students: Number(response.headers.get('X-Report-Student-Count') || 0) };
}
async function encodeBase64(bytes: Uint8Array) {
  const parts: string[] = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    parts.push(String.fromCharCode(...bytes.subarray(i, Math.min(i + step, bytes.length))));
  }
  return btoa(parts.join(''));
}
async function sendDeliveries(admin: SupabaseClient<any, 'public', any>, runId: string, deliveries: Array<Record<string, any>>, signedUrl: string, filters: ReturnType<typeof validateFilters>) {
  let sent = 0, failed = 0, uncertain = 0;
  for (const delivery of deliveries) {
    const email = normalizeEmail(delivery.recipient_email);
    const payload = {
      action: 'send',
      deliveryId: delivery.id,
      to: email,
      subject: 'LPK Yoshida Gakkou — ' + reportTitle(filters.reportType),
      body: 'Yth. Penerima Laporan,\n\nTerlampir laporan ' + reportTitle(filters.reportType) + ' yang diminta oleh Master Admin LPK Yoshida Gakkou.\n\nFilter laporan terlampir sesuai pilihan pada aplikasi.\n\nEmail ini dikirim secara manual melalui sistem LPK Yoshida Gakkou.',
      filename: 'Laporan-' + filters.reportType + '-' + new Date().toISOString().slice(0, 10) + '.pdf',
      pdfUrl: signedUrl,
    };
    const patch: Record<string, unknown> = {
      attempt_count: Number(delivery.attempt_count || 0) + 1,
      last_attempt_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      provider: 'google_apps_script',
    };
    try {
      await admin.from('yg_report_deliveries').update({ ...patch, status: 'pending' }).eq('id', delivery.id);
      const response = await callBridge(payload);
      const update = await admin.from('yg_report_deliveries').update({
        ...patch,
        status: 'sent',
        provider_message_id: response.deliveryId ? String(response.deliveryId) : delivery.id,
        error_code: null,
        error_message: null,
        delivered_at: new Date().toISOString(),
      }).eq('id', delivery.id);
      if (update.error) throw new Error('Email terkirim tetapi pencatatan status gagal: ' + update.error.message);
      sent++;
    } catch (error) {
      const isUncertain = (error as Error & { uncertain?: boolean }).uncertain === true ||
        /tidak dapat dipastikan|uncertain|redirect|email terkirim tetapi pencatatan status gagal/i.test(error instanceof Error ? error.message : String(error));
      const message = error instanceof Error ? error.message : 'Pengiriman gagal.';
      await admin.from('yg_report_deliveries').update({
        ...patch,
        status: 'failed',
        error_code: isUncertain ? 'provider_uncertain' : 'provider_error',
        error_message: message.slice(0, 500),
      }).eq('id', delivery.id);
      failed++;
      if (isUncertain) uncertain++;
    }
  }
  const { data: allDeliveries, error: summaryError } = await admin.from('yg_report_deliveries')
    .select('status,error_code').eq('run_id', runId);
  if (summaryError) throw new Error('Email telah diproses tetapi ringkasan riwayat gagal dibaca: ' + summaryError.message);
  const total = (allDeliveries || []).length;
  sent = (allDeliveries || []).filter(x => x.status === 'sent').length;
  failed = (allDeliveries || []).filter(x => x.status === 'failed').length;
  uncertain = (allDeliveries || []).filter(x => x.status === 'failed' && x.error_code === 'provider_uncertain').length;
  const status = total > 0 && sent === total ? 'sent' : sent > 0 ? 'partial' : 'failed';
  await admin.from('yg_report_runs').update({
    status, finished_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }).eq('id', runId);
  return { sent, failed, uncertain, total, status };
}

if (import.meta.main) Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed.' }, 405);
  try {
    const text = await req.text();
    if (text.length > 16000) return json(req, { error: 'Permintaan terlalu besar.' }, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(text); } catch { return json(req, { error: 'Body JSON tidak valid.' }, 400); }
    const ctx = await getAuth(req);
    const action = String(body.action || '');

    if (action === 'connect') {
      const result = await processConnection(ctx.admin);
      return json(req, { ok: true, message: 'Koneksi Gmail aktif.', ...result });
    }
    if (action === 'test') {
      const result = await processTest(ctx.admin);
      return json(req, { ok: true, message: 'Email tes berhasil dikirim ke akun pengirim.', ...result });
    }
    if (action === 'retry-failed') {
      if (body.confirmed !== true) return json(req, { error: 'Konfirmasi percobaan ulang wajib dilakukan.' }, 400);
      const runId = String(body.runId || '');
      if (!/^[0-9a-f-]{32,36}$/i.test(runId)) return json(req, { error: 'ID riwayat laporan tidak valid.' }, 400);
      const [{ data: run, error: runError }, { data: settings, error: settingsError }] = await Promise.all([
        ctx.admin.from('yg_report_runs').select('id,status,report_type,filter_snapshot,sender_email,pdf_storage_path').eq('id', runId).maybeSingle(),
        ctx.admin.from('yg_report_settings').select('sender_email,sender_authorized').eq('singleton_id', 1).single(),
      ]);
      if (runError || !run) return json(req, { error: 'Riwayat laporan tidak ditemukan.' }, 404);
      if (!['partial', 'failed'].includes(run.status)) return json(req, { error: 'Hanya laporan sebagian berhasil atau gagal yang dapat diproses ulang.' }, 409);
      if (settingsError || !settings || settings.sender_authorized !== true) return json(req, { error: 'Akun Gmail belum terhubung.' }, 409);
      if (normalizeEmail(run.sender_email) !== normalizeEmail(settings.sender_email)) {
        return json(req, { error: 'Alamat pengirim berubah sejak laporan dibuat. Periksa ulang pengirim sebelum mencoba lagi.' }, 409);
      }
      if (!run.pdf_storage_path) return json(req, { error: 'File PDF asli tidak tersedia untuk dikirim ulang.' }, 409);
      const filters = validateFilters(run.filter_snapshot);
      const { data: failedRows, error: deliveriesError } = await ctx.admin.from('yg_report_deliveries')
        .select('id,recipient_email,status,attempt_count,error_code')
        .eq('run_id', runId).eq('status', 'failed').eq('error_code', 'provider_error');
      if (deliveriesError) throw new Error('Gagal membaca pengiriman gagal: ' + deliveriesError.message);
      if (!failedRows?.length) return json(req, { error: 'Tidak ada pengiriman gagal yang aman untuk dicoba ulang. Status tidak pasti harus diperiksa manual di Gmail Terkirim.' }, 409);
      const url = await signedPdfUrl(ctx.admin, run.pdf_storage_path);
      await ctx.admin.from('yg_report_runs').update({ status: 'sending', updated_at: new Date().toISOString() }).eq('id', runId);
      const outcome = await sendDeliveries(ctx.admin, runId, failedRows, url, filters);
      return json(req, { ok: true, runId, retried: failedRows.length, ...outcome });
    }

    if (action !== 'send') return json(req, { error: 'Aksi tidak dikenal.' }, 400);
    if (body.confirmed !== true) return json(req, { error: 'Konfirmasi pengiriman wajib dilakukan.' }, 400);

    const idempotencyKey = String(body.idempotencyKey || '');
    if (!/^[0-9a-f-]{32,36}$/i.test(idempotencyKey)) return json(req, { error: 'ID pengiriman tidak valid.' }, 400);
    const filters = validateFilters(body.filters);
    const { data: settings, error: settingsError } = await ctx.admin.from('yg_report_settings')
      .select('sender_email,sender_authorized').eq('singleton_id', 1).single();
    if (settingsError || !settings || settings.sender_authorized !== true) {
      return json(req, { error: 'Akun Gmail belum terhubung. Hubungkan dan tes email terlebih dahulu.' }, 409);
    }
    const sender = normalizeEmail(settings.sender_email);
    const { data: recipients, error: recipientError } = await ctx.admin.from('yg_report_recipients')
      .select('email').eq('is_active', true).order('email', { ascending: true });
    if (recipientError) throw new Error('Gagal membaca daftar penerima: ' + recipientError.message);
    const list = [...new Set((recipients || []).map(x => normalizeEmail(x.email)))];
    if (!list.length) return json(req, { error: 'Belum ada penerima email aktif yang tersimpan.' }, 400);
    if (list.length > 20) return json(req, { error: 'Maksimal 20 penerima untuk satu pengiriman manual. Pecah menjadi beberapa pengiriman bila diperlukan.' }, 400);

    const existing = await ctx.admin.from('yg_report_runs').select('id,status').eq('idempotency_key', idempotencyKey).maybeSingle();
    if (existing.data) return json(req, { error: 'Permintaan ini sudah pernah diproses.', runId: existing.data.id, status: existing.data.status }, 409);

    const { bytes: pdf, students } = await makeServerPdf(ctx, filters);
    const runId = crypto.randomUUID();
    const path = runId + '/Laporan-' + filters.reportType + '.pdf';
    await ensureBucket(ctx.admin);
    const upload = await ctx.admin.storage.from(BUCKET).upload(path, pdf, {
      contentType: 'application/pdf', upsert: false, cacheControl: '3600',
    });
    if (upload.error) throw new Error('Gagal menyimpan PDF privat: ' + upload.error.message);
    const signedUrl = await signedPdfUrl(ctx.admin, path);

    const insertRun = await ctx.admin.from('yg_report_runs').insert({
      id: runId,
      idempotency_key: idempotencyKey,
      initiated_by: ctx.user.id,
      report_type: filters.reportType,
      filter_snapshot: filters,
      summary_snapshot: { students, period: periodLabel(filters) },
      sender_email: sender,
      status: 'sending',
      pdf_storage_path: path,
      started_at: new Date().toISOString(),
    });
    if (insertRun.error) {
      await ctx.admin.storage.from(BUCKET).remove([path]);
      if (insertRun.error.code === '23505') return json(req, { error: 'Permintaan pengiriman ganda ditolak.' }, 409);
      throw new Error('Gagal mencatat pengiriman: ' + insertRun.error.message);
    }
    const insertDeliveries = await ctx.admin.from('yg_report_deliveries')
      .insert(list.map(recipient_email => ({ run_id: runId, recipient_email, status: 'pending' })))
      .select('id,recipient_email,status,attempt_count');
    if (insertDeliveries.error) {
      await ctx.admin.from('yg_report_runs').update({ status: 'failed', finished_at: new Date().toISOString() }).eq('id', runId);
      throw new Error('Gagal mencatat penerima pengiriman: ' + insertDeliveries.error.message);
    }

    const outcome = await sendDeliveries(ctx.admin, runId, insertDeliveries.data || [], signedUrl, filters);
    return json(req, { ok: true, runId, sender, students, recipients: list.length, ...outcome });
  } catch (error) {
    if (error instanceof Response) return new Response(error.body, { status: error.status, headers: { ...cors(req), 'Content-Type': 'application/json' } });
    const message = error instanceof Error ? error.message : 'Kesalahan internal saat mengirim laporan.';
    console.error('report-send error: ' + message);
    return json(req, { error: message }, /valid|wajib|maksimal|belum ada|tidak valid/i.test(message) ? 400 : 500);
  }
});
