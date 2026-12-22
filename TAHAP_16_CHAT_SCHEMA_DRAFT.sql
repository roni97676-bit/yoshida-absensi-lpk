-- DRAFT ONLY: Tahap 16 chat schema and access design.
-- Do not run against the active Supabase project before review and approval.
-- Preview and Production currently share the same Supabase project.

create schema if not exists private;
grant usage on schema private to authenticated;

create table public.yg_chat_conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('direct', 'group')),
  title text,
  direct_key text,
  created_by uuid not null references public.app_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint yg_chat_conversations_kind_fields_check check (
    (kind = 'direct' and title is null and direct_key is not null)
    or
    (kind = 'group' and direct_key is null and nullif(btrim(title), '') is not null
      and char_length(btrim(title)) <= 80)
  )
);

create unique index yg_chat_conversations_direct_key_uidx
  on public.yg_chat_conversations (direct_key)
  where kind = 'direct';

create table public.yg_chat_members (
  conversation_id uuid not null references public.yg_chat_conversations(id) on delete cascade,
  user_id uuid not null references public.app_users(id) on delete cascade,
  member_role text not null default 'member' check (member_role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  last_read_at timestamptz,
  primary key (conversation_id, user_id)
);

create index yg_chat_members_user_active_idx
  on public.yg_chat_members (user_id, conversation_id)
  where left_at is null;

create table public.yg_chat_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.yg_chat_conversations(id) on delete cascade,
  sender_id uuid not null references public.app_users(id) on delete cascade,
  body text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.app_users(id) on delete set null,
  constraint yg_chat_messages_body_state_check check (
    (deleted_at is null and body is not null and char_length(btrim(body)) between 1 and 2000)
    or (deleted_at is not null and body is null)
  )
);

create index yg_chat_messages_conversation_created_idx
  on public.yg_chat_messages (conversation_id, created_at desc, id desc);

create table public.yg_chat_message_hides (
  message_id uuid not null references public.yg_chat_messages(id) on delete cascade,
  user_id uuid not null references public.app_users(id) on delete cascade,
  hidden_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create or replace function private.yg_chat_is_active_user(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1 from public.app_users u
    where u.id = p_user_id and u.active is true
  );
$function$;

create or replace function private.yg_chat_is_member(p_conversation_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.yg_chat_members m
    join public.app_users u on u.id = m.user_id and u.active is true
    where m.conversation_id = p_conversation_id
      and m.user_id = p_user_id
      and m.left_at is null
  );
$function$;

create or replace function public.yg_chat_directory(p_query text default null)
returns table (user_id uuid, display_name text, user_role text)
language sql
stable
security definer
set search_path = ''
as $function$
  select u.id, u.name, u.role
  from public.app_users u
  where public.yg_is_active()
    and u.active is true
    and (
      nullif(btrim(p_query), '') is null
      or position(lower(left(btrim(p_query), 80)) in lower(coalesce(u.name, ''))) > 0
    )
  order by u.name, u.id;
$function$;

-- Return only the minimal profile fields for members of conversations visible
-- to the caller. This keeps the UI from needing broad access to app_users.
create or replace function public.yg_chat_inbox_profiles(p_conversation_ids uuid[])
returns table (
  conversation_id uuid,
  user_id uuid,
  display_name text,
  user_role text,
  member_role text,
  left_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select m.conversation_id, u.id, u.name, u.role, m.member_role, m.left_at
  from public.yg_chat_members m
  join public.app_users u on u.id = m.user_id and u.active is true
  where public.yg_is_active()
    and m.conversation_id = any(coalesce(p_conversation_ids, array[]::uuid[]))
    and private.yg_chat_is_member(m.conversation_id, (select auth.uid()));
$function$;

create or replace function public.yg_chat_create_direct(p_other_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_low uuid;
  v_high uuid;
  v_key text;
  v_conversation_id uuid;
begin
  if v_uid is null or not public.yg_is_active() then
    raise exception 'Akun aktif diperlukan.' using errcode = '42501';
  end if;
  if p_other_user_id is null or p_other_user_id = v_uid
     or not private.yg_chat_is_active_user(p_other_user_id) then
    raise exception 'Penerima tidak tersedia.' using errcode = '22023';
  end if;

  v_low := least(v_uid, p_other_user_id);
  v_high := greatest(v_uid, p_other_user_id);
  v_key := v_low::text || ':' || v_high::text;

  insert into public.yg_chat_conversations (kind, direct_key, created_by)
  values ('direct', v_key, v_uid)
  on conflict (direct_key) where kind = 'direct' do nothing
  returning id into v_conversation_id;

  if v_conversation_id is null then
    select c.id into v_conversation_id
    from public.yg_chat_conversations c
    where c.kind = 'direct' and c.direct_key = v_key;
  end if;

  insert into public.yg_chat_members (conversation_id, user_id, member_role)
  values (v_conversation_id, v_uid, 'member'),
         (v_conversation_id, p_other_user_id, 'member')
  on conflict (conversation_id, user_id)
  do update set left_at = null, joined_at = now();

  return v_conversation_id;
end;
$function$;

create or replace function public.yg_chat_create_group(p_title text, p_member_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_ids uuid[];
  v_id uuid;
  v_conversation_id uuid;
begin
  if v_uid is null or not public.yg_is_active() then
    raise exception 'Akun aktif diperlukan.' using errcode = '42501';
  end if;
  if nullif(btrim(p_title), '') is null or char_length(btrim(p_title)) > 80 then
    raise exception 'Nama grup harus berisi 1 sampai 80 karakter.' using errcode = '22023';
  end if;

  select coalesce(array_agg(x.user_id order by x.user_id), array[]::uuid[])
    into v_ids
  from (
    select distinct u.user_id
    from unnest(coalesce(p_member_ids, array[]::uuid[]) || array[v_uid]) as u(user_id)
    where u.user_id is not null
  ) x;

  if cardinality(v_ids) < 2 then
    raise exception 'Grup harus memiliki sedikitnya dua anggota.' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(v_ids) as x(user_id)
    where not private.yg_chat_is_active_user(x.user_id)
  ) then
    raise exception 'Semua anggota grup harus memiliki akun aktif.' using errcode = '22023';
  end if;

  insert into public.yg_chat_conversations (kind, title, created_by)
  values ('group', btrim(p_title), v_uid)
  returning id into v_conversation_id;

  foreach v_id in array v_ids loop
    insert into public.yg_chat_members (conversation_id, user_id, member_role)
    values (v_conversation_id, v_id, case when v_id = v_uid then 'owner' else 'member' end);
  end loop;

  return v_conversation_id;
end;
$function$;

create or replace function public.yg_chat_group_add_members(p_conversation_id uuid, p_user_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_ids uuid[];
  v_id uuid;
begin
  if v_uid is null or not public.yg_is_active() or not exists (
    select 1 from public.yg_chat_conversations c
    join public.yg_chat_members m on m.conversation_id = c.id
    where c.id = p_conversation_id and c.kind = 'group'
      and m.user_id = v_uid and m.member_role = 'owner' and m.left_at is null
  ) then
    raise exception 'Hanya owner grup aktif yang dapat menambah anggota.' using errcode = '42501';
  end if;

  select coalesce(array_agg(x.user_id order by x.user_id), array[]::uuid[])
    into v_ids
  from (select distinct u.user_id from unnest(coalesce(p_user_ids, array[]::uuid[])) as u(user_id)
        where u.user_id is not null) x;

  if exists (select 1 from unnest(v_ids) as x(user_id)
             where not private.yg_chat_is_active_user(x.user_id)) then
    raise exception 'Semua anggota grup harus memiliki akun aktif.' using errcode = '22023';
  end if;

  foreach v_id in array v_ids loop
    insert into public.yg_chat_members (conversation_id, user_id, member_role)
    values (p_conversation_id, v_id, 'member')
    on conflict (conversation_id, user_id)
    do update set left_at = null, joined_at = now()
      where yg_chat_members.left_at is not null;
  end loop;
end;
$function$;

create or replace function public.yg_chat_group_remove_member(p_conversation_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.yg_is_active() or not exists (
    select 1 from public.yg_chat_conversations c
    join public.yg_chat_members owner_m on owner_m.conversation_id = c.id
    where c.id = p_conversation_id and c.kind = 'group'
      and owner_m.user_id = auth.uid() and owner_m.member_role = 'owner' and owner_m.left_at is null
  ) then
    raise exception 'Hanya owner grup aktif yang dapat mengeluarkan anggota.' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Owner tidak dapat mengeluarkan dirinya sendiri.' using errcode = '22023';
  end if;

  update public.yg_chat_members
  set left_at = now()
  where conversation_id = p_conversation_id
    and user_id = p_user_id and member_role = 'member' and left_at is null;
  if not found then
    raise exception 'Anggota aktif tidak ditemukan.' using errcode = '22023';
  end if;
end;
$function$;

create or replace function public.yg_chat_group_rename(p_conversation_id uuid, p_title text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.yg_is_active() or nullif(btrim(p_title), '') is null
     or char_length(btrim(p_title)) > 80 then
    raise exception 'Permintaan tidak valid.' using errcode = '22023';
  end if;
  update public.yg_chat_conversations c
  set title = btrim(p_title)
  where c.id = p_conversation_id and c.kind = 'group'
    and exists (
      select 1 from public.yg_chat_members m
      where m.conversation_id = c.id and m.user_id = auth.uid()
        and m.member_role = 'owner' and m.left_at is null
    );
  if not found then
    raise exception 'Hanya owner grup aktif yang dapat mengganti nama.' using errcode = '42501';
  end if;
end;
$function$;

create or replace function public.yg_chat_mark_read(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.yg_is_active() then
    raise exception 'Akun aktif diperlukan.' using errcode = '42501';
  end if;
  update public.yg_chat_members
  set last_read_at = clock_timestamp()
  where conversation_id = p_conversation_id and user_id = auth.uid() and left_at is null;
  if not found then
    raise exception 'Percakapan tidak ditemukan.' using errcode = '42501';
  end if;
end;
$function$;

create or replace function public.yg_chat_hide_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_conversation_id uuid;
  v_uid uuid := auth.uid();
begin
  select m.conversation_id into v_conversation_id
  from public.yg_chat_messages m where m.id = p_message_id;
  if v_uid is null or not public.yg_is_active()
     or v_conversation_id is null
     or not private.yg_chat_is_member(v_conversation_id, v_uid) then
    raise exception 'Pesan tidak tersedia.' using errcode = '42501';
  end if;
  insert into public.yg_chat_message_hides (message_id, user_id)
  values (p_message_id, v_uid) on conflict do nothing;
end;
$function$;

create or replace function public.yg_chat_delete_message_for_everyone(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.yg_is_active() then
    raise exception 'Akun aktif diperlukan.' using errcode = '42501';
  end if;
  update public.yg_chat_messages m
  set body = null, deleted_at = clock_timestamp(), deleted_by = v_uid
  where m.id = p_message_id and m.sender_id = v_uid and m.deleted_at is null
    and private.yg_chat_is_member(m.conversation_id, v_uid);
  if not found then
    raise exception 'Pesan tidak ditemukan atau bukan milik Anda.' using errcode = '42501';
  end if;
end;
$function$;

create or replace view public.yg_chat_inbox with (security_invoker = true) as
select
  c.id as conversation_id,
  c.kind,
  c.title,
  c.created_at,
  m.member_role,
  m.last_read_at,
  latest.id as latest_message_id,
  latest.body as latest_message_body,
  latest.sender_id as latest_sender_id,
  latest.created_at as latest_message_at,
  latest.deleted_at as latest_message_deleted_at,
  coalesce(unread.unread_count, 0)::bigint as unread_count
from public.yg_chat_members m
join public.yg_chat_conversations c on c.id = m.conversation_id
left join lateral (
  select x.id, x.body, x.sender_id, x.created_at, x.deleted_at
  from public.yg_chat_messages x
  where x.conversation_id = c.id
    and not exists (
      select 1 from public.yg_chat_message_hides h
      where h.message_id = x.id and h.user_id = m.user_id
    )
  order by x.created_at desc, x.id desc
  limit 1
) latest on true
left join lateral (
  select count(*) as unread_count
  from public.yg_chat_messages x
  where x.conversation_id = c.id
    and x.sender_id <> m.user_id
    and x.deleted_at is null
    and (m.last_read_at is null or x.created_at > m.last_read_at)
    and not exists (
      select 1 from public.yg_chat_message_hides h
      where h.message_id = x.id and h.user_id = m.user_id
    )
) unread on true
where m.user_id = (select auth.uid()) and m.left_at is null;

alter table public.yg_chat_conversations enable row level security;
alter table public.yg_chat_members enable row level security;
alter table public.yg_chat_messages enable row level security;
alter table public.yg_chat_message_hides enable row level security;

revoke all on public.yg_chat_conversations, public.yg_chat_members,
  public.yg_chat_messages, public.yg_chat_message_hides from anon, authenticated;
grant select on public.yg_chat_conversations, public.yg_chat_members to authenticated;
grant select, insert on public.yg_chat_messages to authenticated;
grant select on public.yg_chat_message_hides to authenticated;
grant select on public.yg_chat_inbox to authenticated;

create policy yg_chat_conversations_select
on public.yg_chat_conversations for select to authenticated
using ((select public.yg_is_active()) and (select private.yg_chat_is_member(id, (select auth.uid()))));

create policy yg_chat_members_select
on public.yg_chat_members for select to authenticated
using ((select public.yg_is_active()) and (select private.yg_chat_is_member(conversation_id, (select auth.uid()))));

create policy yg_chat_messages_select
on public.yg_chat_messages for select to authenticated
using ((select public.yg_is_active()) and (select private.yg_chat_is_member(conversation_id, (select auth.uid()))));

create policy yg_chat_messages_insert
on public.yg_chat_messages for insert to authenticated
with check (
  sender_id = (select auth.uid())
  and deleted_at is null and deleted_by is null
  and body is not null and char_length(btrim(body)) between 1 and 2000
  and (select public.yg_is_active())
  and (select private.yg_chat_is_member(conversation_id, (select auth.uid())))
);

create policy yg_chat_message_hides_select
on public.yg_chat_message_hides for select to authenticated
using (
  user_id = (select auth.uid())
  and (select public.yg_is_active())
  and exists (
    select 1 from public.yg_chat_messages x
    where x.id = message_id
      and (select private.yg_chat_is_member(x.conversation_id, (select auth.uid())))
  )
);

revoke all on function private.yg_chat_is_active_user(uuid) from public, anon;
revoke all on function private.yg_chat_is_member(uuid, uuid) from public, anon;
grant execute on function private.yg_chat_is_active_user(uuid) to authenticated;
grant execute on function private.yg_chat_is_member(uuid, uuid) to authenticated;

revoke all on function public.yg_chat_directory(text) from public, anon;
revoke all on function public.yg_chat_inbox_profiles(uuid[]) from public, anon;
revoke all on function public.yg_chat_create_direct(uuid) from public, anon;
revoke all on function public.yg_chat_create_group(text, uuid[]) from public, anon;
revoke all on function public.yg_chat_group_add_members(uuid, uuid[]) from public, anon;
revoke all on function public.yg_chat_group_remove_member(uuid, uuid) from public, anon;
revoke all on function public.yg_chat_group_rename(uuid, text) from public, anon;
revoke all on function public.yg_chat_mark_read(uuid) from public, anon;
revoke all on function public.yg_chat_hide_message(uuid) from public, anon;
revoke all on function public.yg_chat_delete_message_for_everyone(uuid) from public, anon;
grant execute on function public.yg_chat_directory(text) to authenticated;
grant execute on function public.yg_chat_inbox_profiles(uuid[]) to authenticated;
grant execute on function public.yg_chat_create_direct(uuid) to authenticated;
grant execute on function public.yg_chat_create_group(text, uuid[]) to authenticated;
grant execute on function public.yg_chat_group_add_members(uuid, uuid[]) to authenticated;
grant execute on function public.yg_chat_group_remove_member(uuid, uuid) to authenticated;
grant execute on function public.yg_chat_group_rename(uuid, text) to authenticated;
grant execute on function public.yg_chat_mark_read(uuid) to authenticated;
grant execute on function public.yg_chat_hide_message(uuid) to authenticated;
grant execute on function public.yg_chat_delete_message_for_everyone(uuid) to authenticated;

-- Presence is restricted to active users on one topic. The Realtime dashboard
-- must also have "Allow public access" disabled before this channel is private.
create policy yg_chat_presence_receive
on realtime.messages for select to authenticated
using (realtime.topic() = 'yg-online-users' and (select public.yg_is_active()));

create policy yg_chat_presence_publish
on realtime.messages for insert to authenticated
with check (realtime.topic() = 'yg-online-users' and (select public.yg_is_active()));

-- New chat tables and the existing weekly score table need publication events.
alter publication supabase_realtime add table
  public.yg_chat_conversations,
  public.yg_chat_members,
  public.yg_chat_messages,
  public.yg_chat_message_hides,
  public.yg_discipline_weekly_scores;

