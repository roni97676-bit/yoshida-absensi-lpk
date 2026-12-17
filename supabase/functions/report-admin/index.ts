import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.95.0';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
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
  return new Response(JSON.stringify(body), {
    status, headers: { ...cors(req), 'Content-Type': 'application/json' },
  });
}
function apiKey(value: string | undefined, legacy: string | undefined) {
  if (value) {
    try { const parsed = JSON.parse(value); if (parsed.default) return parsed.default; } catch {}
    if (!value.trim().startsWith('{')) return value;
  }
  return legacy || '';
}
export function normalizeEmail(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Alamat email harus berupa teks.');
  const email = value.trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) throw new Error('Format alamat email tidak valid: ' + email);
  return email;
}

export function normalizeRecipientList(value: unknown): string[] {
  if (!Array.isArray(value)) throw new Error('Daftar penerima harus berupa array.');
  if (value.length > 100) throw new Error('Maksimal 100 alamat penerima.');
  return [...new Set(value.map(normalizeEmail))];
}

export function isValidRecipientId(value: unknown): boolean {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function buildSenderSettingsUpdate(senderEmail: unknown, userId: string, updatedAt: string) {
  return {
    sender_email: normalizeEmail(senderEmail),
    sender_authorized: false,
    authorized_at: null,
    updated_by: userId,
    updated_at: updatedAt,
  };
}

if (import.meta.main) Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed.' }, 405);
  try {
    const bodyText = await req.text();
    if (bodyText.length > 32000) return json(req, { error: 'Permintaan terlalu besar.' }, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(bodyText); } catch { return json(req, { error: 'Body JSON tidak valid.' }, 400); }
    const action = String(body.action || '');
    if (!['load', 'save-sender', 'save-recipients', 'deactivate-recipient'].includes(action)) {
      return json(req, { error: 'Aksi tidak dikenal.' }, 400);
    }
    const url = Deno.env.get('SUPABASE_URL') || '';
    const publishable = apiKey(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS'), Deno.env.get('SUPABASE_ANON_KEY'));
    const secret = apiKey(Deno.env.get('SUPABASE_SECRET_KEYS'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
    if (!url || !publishable || !secret) return json(req, { error: 'Konfigurasi Supabase server belum lengkap.' }, 500);
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return json(req, { error: 'Sesi login tidak ditemukan.' }, 401);
    const auth = createClient(url, publishable, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await auth.auth.getUser(token);
    if (authError || !user) return json(req, { error: 'Sesi login tidak valid atau sudah berakhir.' }, 401);
    const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: profile, error: profileError } = await admin.from('app_users')
      .select('id,active,is_master').eq('id', user.id).maybeSingle();
    if (profileError || !profile || profile.is_master !== true || profile.active !== true) {
      return json(req, { error: 'Akses ditolak: hanya Master Admin aktif.' }, 403);
    }

    if (action === 'load') {
      const [settingsResult, recipientsResult, runsResult] = await Promise.all([
        admin.from('yg_report_settings').select('singleton_id,sender_email,sender_authorized,provider,authorized_at,updated_at').eq('singleton_id', 1).single(),
        admin.from('yg_report_recipients').select('id,email,is_active,created_at,updated_at').order('email', { ascending: true }),
        admin.from('yg_report_runs').select('id,report_type,filter_snapshot,summary_snapshot,sender_email,status,created_at,started_at,finished_at')
          .order('created_at', { ascending: false }).limit(30),
      ]);
      if (settingsResult.error) throw new Error('Gagal membaca pengaturan pengirim: ' + settingsResult.error.message);
      if (recipientsResult.error) throw new Error('Gagal membaca penerima: ' + recipientsResult.error.message);
      if (runsResult.error) throw new Error('Gagal membaca riwayat: ' + runsResult.error.message);
      const runIds = (runsResult.data || []).map(x => x.id);
      let deliveries: unknown[] = [];
      if (runIds.length) {
        const result = await admin.from('yg_report_deliveries')
          .select('id,run_id,recipient_email,status,attempt_count,provider_message_id,error_code,error_message,created_at,last_attempt_at,delivered_at')
          .in('run_id', runIds).order('created_at', { ascending: true }).limit(600);
        if (result.error) throw new Error('Gagal membaca detail pengiriman: ' + result.error.message);
        deliveries = result.data || [];
      }
      return json(req, {
        ok: true, settings: settingsResult.data,
        recipients: recipientsResult.data || [],
        runs: runsResult.data || [], deliveries,
      });
    }

    if (action === 'save-sender') {
      const senderUpdate = buildSenderSettingsUpdate(body.senderEmail, user.id, new Date().toISOString());
      const { data, error } = await admin.from('yg_report_settings').update(senderUpdate).eq('singleton_id', 1)
        .select('singleton_id,sender_email,sender_authorized,provider,authorized_at,updated_at').single();
      if (error) throw new Error('Gagal menyimpan akun pengirim: ' + error.message);
      return json(req, { ok: true, settings: data, message: 'Alamat pengirim tersimpan. Otorisasi Gmail tetap diperlukan.' });
    }

    if (action === 'save-recipients') {
      let requested: string[];
      try {
        requested = normalizeRecipientList(body.recipients);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Daftar penerima tidak valid.';
        return json(req, { error: message }, 400);
      }
      const { data: existing, error: existingError } = await admin.from('yg_report_recipients')
        .select('id,email,is_active');
      if (existingError) throw new Error('Gagal membaca penerima yang tersimpan: ' + existingError.message);
      const map = new Map((existing || []).map(x => [String(x.email).toLowerCase(), x]));
      const keep = new Set(requested);
      for (const email of requested) {
        const old = map.get(email);
        if (old) {
          if (!old.is_active) {
            const { error } = await admin.from('yg_report_recipients')
              .update({ is_active: true, updated_by: user.id, updated_at: new Date().toISOString() }).eq('id', old.id);
            if (error) throw new Error('Gagal mengaktifkan penerima ' + email + ': ' + error.message);
          }
        } else {
          const { error } = await admin.from('yg_report_recipients').insert({ email, is_active: true, created_by: user.id, updated_by: user.id });
          if (error) throw new Error('Gagal menambahkan penerima ' + email + ': ' + error.message);
        }
      }
      for (const old of existing || []) {
        const email = String(old.email).toLowerCase();
        if (old.is_active && !keep.has(email)) {
          const { error } = await admin.from('yg_report_recipients')
            .update({ is_active: false, updated_by: user.id, updated_at: new Date().toISOString() }).eq('id', old.id);
          if (error) throw new Error('Gagal menonaktifkan penerima ' + email + ': ' + error.message);
        }
      }
      const result = await admin.from('yg_report_recipients')
        .select('id,email,is_active,created_at,updated_at').order('email', { ascending: true });
      if (result.error) throw new Error('Daftar penerima tersimpan tetapi gagal dimuat ulang: ' + result.error.message);
      return json(req, { ok: true, recipients: result.data || [] });
    }

    if (action === 'deactivate-recipient') {
      const id = String(body.id || '');
      if (!isValidRecipientId(id)) {
        return json(req, { error: 'ID penerima tidak valid.' }, 400);
      }
      const { data, error } = await admin.from('yg_report_recipients')
        .update({ is_active: false, updated_by: user.id, updated_at: new Date().toISOString() })
        .eq('id', id).select('id,email,is_active').maybeSingle();
      if (error) throw new Error('Gagal menonaktifkan penerima: ' + error.message);
      if (!data) return json(req, { error: 'Penerima tidak ditemukan.' }, 404);
      return json(req, { ok: true, recipient: data });
    }
    return json(req, { error: 'Aksi tidak dikenal.' }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Kesalahan internal.';
    console.error('report-admin error:', message);
    return json(req, { error: message }, 500);
  }
});
