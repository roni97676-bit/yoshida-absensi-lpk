
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: cors });
  }

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  try {
    const url = Deno.env.get('SUPABASE_URL')!;

    const publishableKeys = JSON.parse(
      Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}'
    );

    const secretKeys = JSON.parse(
      Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'
    );

    const publishableKey = publishableKeys.default;
    const secretKey = secretKeys.default;

    if (!publishableKey || !secretKey) {
      return json({
        error: 'Supabase publishable atau secret key tidak tersedia.'
      }, 500);
    }

    const authHeader = req.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '');

    if (!token) {
      return json({ error: 'Token login tidak ditemukan.' }, 401);
    }

    // Client khusus validasi pengguna
    const authClient = createClient(url, publishableKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const {
      data: { user: caller },
      error: authError,
    } = await authClient.auth.getUser(token);

    if (authError || !caller) {
      return json({
        error: 'Validasi token gagal',
        auth_error: authError?.message ?? null,
      }, 401);
    }

    // Client khusus operasi admin
    const admin = createClient(url, secretKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const {
      data: callerProfile,
      error: profileError,
    } = await admin
      .from('app_users')
      .select('role, active, is_master')
      .eq('id', caller.id)
      .maybeSingle();

    if (
      profileError ||
      !callerProfile ||
      callerProfile.is_master !== true ||
      callerProfile.active !== true
    ) {
      return json({ error: 'Akses ditolak: hanya Master Admin aktif yang boleh mengelola akun.' }, 403);
    }

    const body = await req.json();
    const { action, email, name, phone, role, perms, password, active } = body;

    if (action === 'login-activity') {
      const { data: profiles, error: profilesError } = await admin
        .from('app_users')
        .select('id, email');

      if (profilesError) {
        return json({ error: 'Gagal membaca daftar akun: ' + profilesError.message }, 500);
      }

      const profileIds = new Set((profiles || []).map((profile: { id: string }) => profile.id));
      const loginUsers: Array<{ id: string; email: string; last_sign_in_at: string | null }> = [];

      for (let page = 1; ; page++) {
        const { data, error } = await admin.auth.admin.listUsers({
          page,
          perPage: 1000,
        });

        if (error) {
          return json({ error: 'Gagal membaca riwayat login: ' + error.message }, 500);
        }

        const authUsers = data?.users || [];
        for (const authUser of authUsers) {
          if (!profileIds.has(authUser.id)) continue;
          loginUsers.push({
            id: authUser.id,
            email: (authUser.email || '').trim().toLowerCase(),
            last_sign_in_at: authUser.last_sign_in_at ?? null,
          });
        }

        if (authUsers.length < 1000) break;
        if (page >= 100) {
          return json({ error: 'Jumlah akun melewati batas pembacaan riwayat login.' }, 500);
        }
      }

      return json({ ok: true, users: loginUsers });
    }

    if (!email || typeof email !== 'string') {
      return json({ error: 'Email wajib diisi.' }, 400);
    }

    const normalizedEmail = email.trim().toLowerCase();

    if (action === 'create') {
      const allowedRoles = ['sensei', 'pengawas', 'tester'];
      const requestedRole = typeof role === 'string' ? role : 'sensei';
      if (!allowedRoles.includes(requestedRole)) {
        return json({ error: 'Role Admin hanya tersedia untuk Master Admin.' }, 400);
      }
      if (!name || typeof password !== 'string' || password.length < 8) {
        return json({
          error: 'Nama dan password minimal 8 karakter wajib diisi.'
        }, 400);
      }

      const { data, error } = await admin.auth.admin.createUser({
        email: normalizedEmail,
        password,
        email_confirm: true,
      });

      if (error) return json({ error: error.message }, 400);

      const { error: insertError } = await admin
        .from('app_users')
        .insert({
          id: data.user.id,
          email: normalizedEmail,
          name,
          phone: phone || null,
          role: requestedRole,
          perms: requestedRole === 'pengawas'
            ? { rekap: true, export: true, edit: false, siswa: false }
            : (perms || {}),
          active: true,
        });

      if (insertError) {
        await admin.auth.admin.deleteUser(data.user.id);
        return json({ error: insertError.message }, 400);
      }

      return json({ ok: true });
    }

    const {
      data: profile,
      error: lookupError,
    } = await admin
      .from('app_users')
      .select('id, email, role, is_master')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (lookupError || !profile) {
      return json({ error: 'Akun tidak ditemukan.' }, 404);
    }

    if (profile.is_master === true && action !== 'update') {
      return json({ error: 'Akun Master Admin tidak boleh dinonaktifkan atau dihapus melalui pengelolaan akun.' }, 403);
    }

    if (profile.id === caller.id && action === 'set-active' && active === false) {
      return json({
        error: 'Tidak bisa menonaktifkan akun sendiri.'
      }, 400);
    }

    if (action === 'update') {
      if (
        password !== undefined &&
        password !== null &&
        password !== '' &&
        (typeof password !== 'string' || password.length < 8)
      ) {
        return json({ error: 'Password minimal 8 karakter.' }, 400);
      }

      const allowedRoles = ['sensei', 'pengawas', 'tester'];
      const requestedRole = typeof role === 'string' ? role : 'sensei';
      if (profile.is_master !== true && !allowedRoles.includes(requestedRole)) {
        return json({ error: 'Peran tersebut tidak diizinkan. Admin hanya boleh menjadi Master Admin.' }, 400);
      }
      const patch: Record<string, unknown> = profile.is_master === true
        ? { name, phone: phone || null, updated_at: new Date().toISOString() }
        : {
            name,
            phone: phone || null,
            role: requestedRole,
            perms: requestedRole === 'pengawas'
              ? { rekap: true, export: true, edit: false, siswa: false }
              : (perms || {}),
            updated_at: new Date().toISOString(),
          };

      const { error } = await admin
        .from('app_users')
        .update(patch)
        .eq('id', profile.id);

      if (error) return json({ error: error.message }, 400);

      if (password) {
        const { error: pwError } = await admin.auth.admin.updateUserById(
          profile.id,
          { password }
        );

        if (pwError) return json({ error: pwError.message }, 400);
      }

      return json({ ok: true });
    }

    if (action === 'set-active') {
      const { error } = await admin
        .from('app_users')
        .update({
          active: !!active,
          updated_at: new Date().toISOString(),
        })
        .eq('id', profile.id);

      if (error) return json({ error: error.message }, 400);

      return json({ ok: true });
    }

    if (action === 'delete') {
      if (profile.id === caller.id) {
        return json({ error: 'Tidak bisa menghapus akun yang sedang digunakan.' }, 400);
      }

      // Do not remove an account when it owns or authored data that must be retained.
      // Chat and report history stay intact; accounts with such links must be deactivated instead.
      const protectedReferences = [
        {
          label: 'riwayat perubahan kedisiplinan',
          query: () => admin.from('yg_discipline_history').select('id', { count: 'exact', head: true }).eq('changed_by', profile.id),
        },
        {
          label: 'nilai kedisiplinan',
          query: () => admin.from('yg_discipline_scores').select('nis', { count: 'exact', head: true }).eq('updated_by', profile.id),
        },
        {
          label: 'riwayat kedisiplinan mingguan',
          query: () => admin.from('yg_discipline_weekly_scores').select('nis', { count: 'exact', head: true }).eq('updated_by', profile.id),
        },
        {
          label: 'catatan profil siswa yang dibuat',
          query: () => admin.from('yg_student_notes').select('id', { count: 'exact', head: true }).eq('created_by', profile.id),
        },
        {
          label: 'laporan yang pernah dimulai',
          query: () => admin.from('yg_report_runs').select('id', { count: 'exact', head: true }).eq('initiated_by', profile.id),
        },
        {
          label: 'percakapan chat yang dibuat',
          query: () => admin.from('yg_chat_conversations').select('id', { count: 'exact', head: true }).eq('created_by', profile.id),
        },
        {
          label: 'keanggotaan percakapan chat',
          query: () => admin.from('yg_chat_members').select('conversation_id', { count: 'exact', head: true }).eq('user_id', profile.id),
        },
        {
          label: 'pesan chat yang dikirim',
          query: () => admin.from('yg_chat_messages').select('id', { count: 'exact', head: true }).eq('sender_id', profile.id),
        },
        {
          label: 'pengaturan pesan chat pribadi',
          query: () => admin.from('yg_chat_message_hides').select('message_id', { count: 'exact', head: true }).eq('user_id', profile.id),
        },
      ];

      const linked: string[] = [];
      for (const reference of protectedReferences) {
        const { count, error: referenceError } = await reference.query();
        if (referenceError) {
          return json({
            error: 'Gagal memeriksa keterkaitan akun (' + reference.label + '): ' + referenceError.message,
          }, 500);
        }
        if ((count || 0) > 0) linked.push(reference.label + ': ' + count);
      }

      if (linked.length) {
        return json({
          error: 'Akun tidak dapat dihapus karena masih terhubung dengan data yang harus dipertahankan (' +
            linked.join('; ') +
            '). Gunakan Nonaktifkan agar akses dihentikan tanpa menghilangkan riwayat.',
        }, 409);
      }

      const { error: deleteError } = await admin.auth.admin.deleteUser(profile.id);
      if (deleteError) return json({ error: deleteError.message }, 400);

      return json({ ok: true });
    }

    return json({ error: 'Aksi tidak dikenal.' }, 400);

  } catch (e) {
    return json({
      error: e instanceof Error ? e.message : 'Internal error'
    }, 500);
  }
});
