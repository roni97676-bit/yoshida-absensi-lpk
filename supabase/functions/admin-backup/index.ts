import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.95.0';

const PAGE_SIZE = 1000;
const MAX_ROWS_PER_TABLE = 100000;

const TABLES = [
  { name: 'app_docs', order: ['collection', 'id'] },
  { name: 'app_users', order: ['id'] },
  { name: 'yg_discipline_scores', order: ['nis'] },
  { name: 'yg_discipline_history', order: ['id'] },
  { name: 'yg_discipline_weekly_scores', order: ['nis', 'week_start'] },
  { name: 'yg_student_notes', order: ['created_at', 'id'] },
  { name: 'survey_periods', order: ['id'] },
  { name: 'survey_questions', order: ['period_id', 'position', 'id'] },
  { name: 'survey_responses', order: ['submitted_at', 'id'] },
  { name: 'survey_answers', order: ['response_id', 'id'] },
  { name: 'survey_access_rate_limits', order: ['window_start', 'key_hash'] },
  { name: 'yg_report_settings', order: ['singleton_id'] },
  { name: 'yg_report_recipients', order: ['id'] },
  { name: 'yg_report_runs', order: ['created_at', 'id'] },
  { name: 'yg_report_deliveries', order: ['created_at', 'id'] },
] as const;

function cors(req: Request) {
  const origin = req.headers.get('Origin') || '';
  const allowed = /^https:\/\/([a-z0-9-]+\.)?yoshida-absensi-lpk\.pages\.dev$/i.test(origin);
  return {
    ...(allowed ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' } : {}),
    'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Expose-Headers': 'Content-Disposition, X-Backup-Record-Count',
  };
}

function reply(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function readKey(value: string | undefined, legacy: string | undefined) {
  if (value) {
    try {
      const parsed = JSON.parse(value);
      if (parsed.default) return parsed.default as string;
    } catch {
      // A non-JSON secret is supported for legacy environments.
    }
    if (!value.trim().startsWith('{')) return value;
  }
  return legacy || '';
}

// Table names are selected only from the static TABLES allowlist above.
async function readAllRows(admin: any, table: string, order: readonly string[]) {
  const all: Record<string, unknown>[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    if (offset >= MAX_ROWS_PER_TABLE) {
      throw new Error('Tabel ' + table + ' melampaui batas backup ' + MAX_ROWS_PER_TABLE + ' baris.');
    }
    let query = admin.from(table).select('*');
    for (const column of order) query = query.order(column, { ascending: true });
    const { data, error } = await query.range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error('Gagal membaca tabel ' + table + ': ' + error.message);
    const page = (data || []) as Record<string, unknown>[];
    all.push(...page);
    if (page.length < PAGE_SIZE) return all;
  }
}

async function readAuthUsers(admin: any) {
  const all: Record<string, unknown>[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
    if (error) throw new Error('Gagal membaca metadata akun Auth: ' + error.message);
    const users = data?.users || [];
    all.push(...users.map((user) => ({
      id: user.id,
      email: user.email ?? null,
      phone: user.phone ?? null,
      created_at: user.created_at ?? null,
      updated_at: user.updated_at ?? null,
      last_sign_in_at: user.last_sign_in_at ?? null,
      email_confirmed_at: user.email_confirmed_at ?? null,
      phone_confirmed_at: user.phone_confirmed_at ?? null,
      confirmed_at: user.confirmed_at ?? null,
      is_anonymous: user.is_anonymous ?? false,
      app_metadata: user.app_metadata ?? {},
      user_metadata: user.user_metadata ?? {},
    })));
    if (users.length < PAGE_SIZE) return all;
    if (all.length >= MAX_ROWS_PER_TABLE) {
      throw new Error('Jumlah akun Auth melampaui batas backup.');
    }
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return reply(req, { error: 'Method not allowed.' }, 405);

  try {
    const url = Deno.env.get('SUPABASE_URL') || '';
    const publishable = readKey(
      Deno.env.get('SUPABASE_PUBLISHABLE_KEYS'),
      Deno.env.get('SUPABASE_ANON_KEY'),
    );
    const secret = readKey(
      Deno.env.get('SUPABASE_SECRET_KEYS'),
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
    );
    if (!url || !publishable || !secret) {
      return reply(req, { error: 'Konfigurasi Supabase server belum lengkap.' }, 500);
    }

    const match = (req.headers.get('Authorization') || '').match(/^Bearer\s+(.+)$/i);
    if (!match) return reply(req, { error: 'Token login tidak ditemukan.' }, 401);

    const authClient = createClient(url, publishable, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await authClient.auth.getUser(match[1]);
    if (authError || !user) {
      return reply(req, { error: 'Sesi login tidak valid atau sudah berakhir.' }, 401);
    }

    const admin = createClient(url, secret, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: profile, error: profileError } = await admin
      .from('app_users')
      .select('id,name,active,is_master')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError || !profile || profile.is_master !== true || profile.active !== true) {
      return reply(req, { error: 'Akses ditolak: hanya Master Admin aktif yang boleh membuat backup.' }, 403);
    }

    const tables: Record<string, Record<string, unknown>[]> = {};
    const recordCounts: Record<string, number> = {};
    let totalRecords = 0;

    for (const table of TABLES) {
      const rows = await readAllRows(admin, table.name, table.order);
      tables[table.name] = rows;
      recordCounts[table.name] = rows.length;
      totalRecords += rows.length;
    }

    const authUsers = await readAuthUsers(admin);
    const generatedAt = new Date().toISOString();
    const backup = {
      format: 'yoshida-gakkou-application-backup',
      format_version: 1,
      generated_at: generatedAt,
      generated_by: { id: user.id, name: profile.name || null },
      scope: {
        public_tables: TABLES.map((table) => table.name),
        auth_users: 'metadata only',
        storage_objects: 'not included',
      },
      record_counts: { ...recordCounts, auth_users: authUsers.length, total_public_table_rows: totalRecords },
      auth_users: authUsers,
      tables,
      restore_notes: [
        'Backup ini berisi data tabel aplikasi dan metadata akun Auth.',
        'Password, password hash, session, access token, refresh token, dan token pemulihan tidak disertakan.',
        'Pembuatan ulang akun Auth setelah pemulihan memerlukan pengaturan ulang password.',
        'Struktur database, RLS, fungsi SQL, trigger, extension, dan file Storage bukan bagian dari file JSON ini.',
      ],
    };

    const stamp = generatedAt.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const filename = 'yoshida-backup-' + stamp + '.json';
    const body = JSON.stringify(backup);
    return new Response(body, {
      status: 200,
      headers: {
        ...cors(req),
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="' + filename + '"',
        'Content-Length': String(new TextEncoder().encode(body).length),
        'X-Backup-Record-Count': String(totalRecords + authUsers.length),
        'Cache-Control': 'no-store, private',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal membuat backup.';
    console.error('admin-backup failed:', message);
    return reply(req, { error: message }, 500);
  }
});
