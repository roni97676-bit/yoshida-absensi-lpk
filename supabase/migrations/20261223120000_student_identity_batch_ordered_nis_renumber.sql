-- Revisi Tahap 19
-- Establish immutable student identities and safely renumber NIS by Batch.
-- This migration intentionally updates student rows in place; it never
-- deletes/reinserts student profiles, attendance, grades, or discipline history.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.yg_student_registry (
  student_id uuid primary key default gen_random_uuid(),
  current_nis text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists private.yg_student_nis_history (
  id bigint generated always as identity primary key,
  student_id uuid not null references private.yg_student_registry(student_id) on delete restrict,
  nis text not null,
  assigned_at timestamptz not null default now(),
  retired_at timestamptz,
  reason text not null default 'initial'
);

create unique index if not exists yg_student_nis_history_one_current
  on private.yg_student_nis_history(nis)
  where retired_at is null;

create index if not exists yg_student_nis_history_student
  on private.yg_student_nis_history(student_id, assigned_at desc);

create table if not exists private.yg_student_nis_counter (
  singleton_id smallint primary key check (singleton_id = 1),
  last_value integer not null check (last_value between 0 and 9999),
  updated_at timestamptz not null default now()
);

alter table private.yg_student_registry enable row level security;
alter table private.yg_student_nis_history enable row level security;
alter table private.yg_student_nis_counter enable row level security;
revoke all on all tables in schema private from public, anon, authenticated;

-- Preflight: fail closed rather than guess a student's Batch or PDF order.
do $$
declare
  v_students integer;
begin
  select count(*) into v_students
  from public.app_docs
  where collection = 'students';

  if v_students = 0 then
    raise exception 'NIS renumber dibatalkan: data siswa kosong.';
  end if;
  if v_students > 999 then
    raise exception 'NIS renumber dibatalkan: lebih dari 999 siswa; rentang ID sementara perlu diperluas.';
  end if;
  if exists (
    select 1 from public.app_docs
    where collection = 'students'
      and (id !~ '^YG[0-9]{4}$' or nullif(btrim(data->>'name'), '') is null)
  ) then
    raise exception 'NIS renumber dibatalkan: ada NIS tidak valid atau nama siswa kosong.';
  end if;
  if exists (
    select 1
    from public.app_docs s
    left join public.app_docs b
      on b.collection = 'batches' and b.id = s.data->>'batchId'
    where s.collection = 'students'
      and (
        coalesce(s.data->>'batchId', '') !~ '^yg-batch-[0-9]{2}$'
        or b.id is null
      )
  ) then
    raise exception 'NIS renumber dibatalkan: ada siswa tanpa Batch yang valid.';
  end if;
  if exists (
    select 1 from public.app_docs
    where collection = 'students'
      and substring(data->>'batchId' from '([0-9]+)$')::integer between 1 and 11
      and coalesce(data->>'sourcePdfRow', '') !~ '^[0-9]+$'
  ) then
    raise exception 'NIS renumber dibatalkan: Batch 1–11 harus memiliki nomor baris PDF numerik.';
  end if;
  if exists (
    select 1
    from public.app_docs
    where collection = 'students'
      and substring(data->>'batchId' from '([0-9]+)
  if exists (
    select 1 from public.app_docs
    where collection = 'attendance'
      and id <> coalesce(data->>'date', '') || '_' || coalesce(data->>'nis', '')
  ) then
    raise exception 'NIS renumber dibatalkan: format ID dokumen absensi tidak sesuai pola tanggal_NIS.';
  end if;
  if exists (
    select 1
    from (
      select data->>'nis' as nis
      from public.app_docs
      where collection in ('attendance', 'grades')
      union all
      select nis from public.yg_discipline_scores
      union all
      select nis from public.yg_discipline_history
      union all
      select nis from public.yg_discipline_weekly_scores
      union all
      select nis from public.yg_student_notes
    ) refs
    where not exists (
      select 1 from public.app_docs s
      where s.collection = 'students' and s.id = refs.nis
    )
  ) then
    raise exception 'NIS renumber dibatalkan: ditemukan riwayat yang tidak terhubung ke profil siswa.';
  end if;
end
$$;

-- Build one deterministic map. Batch 1–11 follow sourcePdfRow; Batch 12
-- has no PDF row, so its students are ordered alphabetically by name.
create temporary table _yg_student_nis_renumber_map on commit drop as
with source as (
  select
    id as old_nis,
    data,
    substring(data->>'batchId' from '([0-9]+)$')::integer as batch_number,
    case
      when coalesce(data->>'sourcePdfRow', '') ~ '^[0-9]+$'
        then (data->>'sourcePdfRow')::integer
      else null
    end as pdf_row,
    gen_random_uuid() as student_id
  from public.app_docs
  where collection = 'students'
),
ranked as (
  select
    *,
    row_number() over (
      order by
        batch_number,
        case when pdf_row is null then 1 else 0 end,
        pdf_row nulls last,
        lower(btrim(data->>'name')) collate "C",
        old_nis
    ) as sequence_number
  from source
)
select
  old_nis,
  'YG' || lpad((9000 + sequence_number)::text, 4, '0') as temporary_nis,
  'YG' || lpad(sequence_number::text, 4, '0') as new_nis,
  student_id,
  sequence_number
from ranked;

create unique index on _yg_student_nis_renumber_map(old_nis);
create unique index on _yg_student_nis_renumber_map(temporary_nis);
create unique index on _yg_student_nis_renumber_map(new_nis);

do $$
begin
  if exists (
    select 1
    from _yg_student_nis_renumber_map m
    join public.app_docs d
      on d.collection = 'students' and d.id = m.temporary_nis
  ) then
    raise exception 'NIS renumber dibatalkan: ID sementara YG9001 dan seterusnya sudah digunakan.';
  end if;
end
$$;

-- Register immutable UUIDs against the current NIS before changing any key.
insert into private.yg_student_registry(student_id, current_nis)
select student_id, old_nis
from _yg_student_nis_renumber_map;

insert into private.yg_student_nis_history(student_id, nis, reason)
select student_id, old_nis, 'NIS sebelum penomoran ulang'
from _yg_student_nis_renumber_map;

-- Attach UUIDs to the student profiles and every existing history record.
update public.app_docs d
set data = coalesce(d.data, '{}'::jsonb) || jsonb_build_object('student_id', m.student_id)
from _yg_student_nis_renumber_map m
where d.collection = 'students' and d.id = m.old_nis;

update public.app_docs d
set data = coalesce(d.data, '{}'::jsonb) || jsonb_build_object('student_id', m.student_id)
from _yg_student_nis_renumber_map m
where d.collection in ('attendance', 'grades')
  and d.data->>'nis' = m.old_nis;

alter table public.yg_discipline_scores
  add column if not exists student_id uuid;
alter table public.yg_discipline_history
  add column if not exists student_id uuid;
alter table public.yg_discipline_weekly_scores
  add column if not exists student_id uuid;
alter table public.yg_student_notes
  add column if not exists student_id uuid;

update public.yg_discipline_scores t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_history t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_weekly_scores t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_student_notes t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

-- Phase 1: move every live NIS to unused temporary IDs. This avoids primary
-- key collisions because the target NIS range overlaps the old NIS range.
update private.yg_student_registry r
set current_nis = m.temporary_nis, updated_at = now()
from _yg_student_nis_renumber_map m
where r.student_id = m.student_id;

update public.app_docs d
set id = m.temporary_nis
from _yg_student_nis_renumber_map m
where d.collection = 'students' and d.id = m.old_nis;

update public.app_docs d
set
  id = (d.data->>'date') || '_' || m.temporary_nis,
  data = jsonb_set(d.data, '{nis}', to_jsonb(m.temporary_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'attendance' and d.data->>'nis' = m.old_nis;

update public.app_docs d
set data = jsonb_set(d.data, '{nis}', to_jsonb(m.temporary_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'grades' and d.data->>'nis' = m.old_nis;

update public.yg_discipline_scores t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_history t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_weekly_scores t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_student_notes t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

-- Phase 2: assign the final contiguous NIS sequence in Batch order.
update private.yg_student_registry r
set current_nis = m.new_nis, updated_at = now()
from _yg_student_nis_renumber_map m
where r.student_id = m.student_id;

update public.app_docs d
set id = m.new_nis
from _yg_student_nis_renumber_map m
where d.collection = 'students' and d.id = m.temporary_nis;

update public.app_docs d
set
  id = (d.data->>'date') || '_' || m.new_nis,
  data = jsonb_set(d.data, '{nis}', to_jsonb(m.new_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'attendance' and d.data->>'nis' = m.temporary_nis;

update public.app_docs d
set data = jsonb_set(d.data, '{nis}', to_jsonb(m.new_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'grades' and d.data->>'nis' = m.temporary_nis;

update public.yg_discipline_scores t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

update public.yg_discipline_history t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

update public.yg_discipline_weekly_scores t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

update public.yg_student_notes t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

-- Preserve both old and new labels in the private NIS history.
update private.yg_student_nis_history h
set retired_at = now()
from _yg_student_nis_renumber_map m
where h.student_id = m.student_id
  and h.nis = m.old_nis
  and h.retired_at is null;

insert into private.yg_student_nis_history(student_id, nis, reason)
select student_id, new_nis, 'Penomoran ulang berdasarkan Batch'
from _yg_student_nis_renumber_map;

-- The counter continues after the final assigned NIS; deleted NIS values
-- are never reused.
insert into private.yg_student_nis_counter(singleton_id, last_value)
select 1, count(*) from _yg_student_nis_renumber_map
on conflict (singleton_id) do update
set last_value = greatest(private.yg_student_nis_counter.last_value, excluded.last_value),
    updated_at = now();

-- Make all relational history tables refer to the immutable UUID as well.
alter table public.yg_discipline_scores
  alter column student_id set not null;
alter table public.yg_discipline_history
  alter column student_id set not null;
alter table public.yg_discipline_weekly_scores
  alter column student_id set not null;
alter table public.yg_student_notes
  alter column student_id set not null;

alter table public.yg_discipline_scores
  add constraint yg_discipline_scores_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;
alter table public.yg_discipline_history
  add constraint yg_discipline_history_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;
alter table public.yg_discipline_weekly_scores
  add constraint yg_discipline_weekly_scores_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;
alter table public.yg_student_notes
  add constraint yg_student_notes_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;

create index if not exists yg_discipline_scores_student_id_idx
  on public.yg_discipline_scores(student_id);
create index if not exists yg_discipline_history_student_id_idx
  on public.yg_discipline_history(student_id);
create index if not exists yg_discipline_weekly_scores_student_id_idx
  on public.yg_discipline_weekly_scores(student_id, week_start);
create index if not exists yg_student_notes_student_id_idx
  on public.yg_student_notes(student_id, created_at desc);

-- Keep the UUID binding in place for future student, attendance, and grade writes.
create or replace function private.yg_bind_app_docs_student_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_student_id uuid;
  v_deleted_at timestamptz;
  v_nis text;
begin
  if new.collection = 'students' then
    if tg_op = 'UPDATE'
       and old.collection = 'students'
       and old.id is distinct from new.id then
      raise exception 'NIS profil tidak dapat diubah langsung. Gunakan proses penomoran ulang yang menjaga identitas siswa.';
    end if;

    if new.id !~ '^YG[0-9]{4}$' then
      raise exception 'NIS tidak valid: gunakan format YG diikuti empat angka.';
    end if;

    select student_id, deleted_at
      into v_student_id, v_deleted_at
    from private.yg_student_registry
    where current_nis = new.id;

    if v_student_id is not null and v_deleted_at is not null then
      raise exception 'NIS ini sudah pernah dipakai dan tidak boleh digunakan kembali.';
    end if;

    if v_student_id is null then
      v_student_id := gen_random_uuid();
      insert into private.yg_student_registry(student_id, current_nis)
      values (v_student_id, new.id)
      on conflict (current_nis) do nothing;

      select student_id, deleted_at
        into v_student_id, v_deleted_at
      from private.yg_student_registry
      where current_nis = new.id;

      if v_deleted_at is not null then
        raise exception 'NIS ini sudah pernah dipakai dan tidak boleh digunakan kembali.';
      end if;

      insert into private.yg_student_nis_history(student_id, nis, reason)
      values (v_student_id, new.id, 'Siswa baru melalui aplikasi')
      on conflict (nis) where retired_at is null do nothing;

      insert into private.yg_student_nis_counter(singleton_id, last_value)
      values (1, substring(new.id from 3)::integer)
      on conflict (singleton_id) do update
        set last_value = greatest(private.yg_student_nis_counter.last_value, excluded.last_value),
            updated_at = now();
    end if;

    new.data := coalesce(new.data, '{}'::jsonb)
      || jsonb_build_object('student_id', v_student_id);
    return new;
  end if;

  if new.collection in ('attendance', 'grades') then
    v_nis := nullif(btrim(new.data->>'nis'), '');
    if v_nis is null then
      raise exception 'Riwayat absensi/nilai harus memiliki NIS siswa.';
    end if;

    select student_id into v_student_id
    from private.yg_student_registry
    where current_nis = v_nis and deleted_at is null;

    if v_student_id is null then
      raise exception 'NIS siswa tidak ditemukan atau sudah dinonaktifkan.';
    end if;

    new.data := coalesce(new.data, '{}'::jsonb)
      || jsonb_build_object('student_id', v_student_id);
  end if;

  return new;
end
$function$;

create trigger yg_bind_student_identity_app_docs
before insert or update of collection, id, data
on public.app_docs
for each row
when (new.collection in ('students', 'attendance', 'grades'))
execute function private.yg_bind_app_docs_student_identity();

-- Direct relational tables receive student_id from their current NIS.
create or replace function private.yg_bind_direct_student_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_student_id uuid;
begin
  select student_id into v_student_id
  from private.yg_student_registry
  where current_nis = new.nis and deleted_at is null;

  if v_student_id is null then
    raise exception 'NIS siswa tidak ditemukan atau sudah dinonaktifkan.';
  end if;

  new.student_id := v_student_id;
  return new;
end
$function$;

create trigger yg_bind_student_identity_discipline_scores
before insert or update of nis
on public.yg_discipline_scores
for each row execute function private.yg_bind_direct_student_identity();

create trigger yg_bind_student_identity_discipline_history
before insert or update of nis
on public.yg_discipline_history
for each row execute function private.yg_bind_direct_student_identity();

create trigger yg_bind_student_identity_discipline_weekly_scores
before insert or update of nis
on public.yg_discipline_weekly_scores
for each row execute function private.yg_bind_direct_student_identity();

create trigger yg_bind_student_identity_student_notes
before insert or update of nis
on public.yg_student_notes
for each row execute function private.yg_bind_direct_student_identity();

-- Retiring a profile marks the ID as historical and prevents NIS reuse.
create or replace function private.yg_retire_student_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_student_id uuid;
begin
  select student_id into v_student_id
  from private.yg_student_registry
  where current_nis = old.id;

  if v_student_id is not null then
    update private.yg_student_registry
    set deleted_at = now(), updated_at = now()
    where student_id = v_student_id and deleted_at is null;

    update private.yg_student_nis_history
    set retired_at = now()
    where student_id = v_student_id and nis = old.id and retired_at is null;
  end if;

  return old;
end
$function$;

create trigger yg_retire_student_identity_after_delete
after delete on public.app_docs
for each row
when (old.collection = 'students')
execute function private.yg_retire_student_identity();

-- New students receive the next NIS automatically. The RPC is the only
-- normal UI path for new profiles; authorization is checked server-side.
create or replace function public.yg_create_student_with_next_nis(p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth, pg_temp
as $function$
declare
  v_next integer;
  v_nis text;
  v_student_id uuid := gen_random_uuid();
  v_data jsonb;
begin
  if auth.uid() is null
     or not public.yg_is_active()
     or not public.yg_can_manage_students() then
    raise exception 'Tidak memiliki izin untuk menambahkan siswa.';
  end if;

  if jsonb_typeof(p_data) is distinct from 'object'
     or nullif(btrim(p_data->>'name'), '') is null then
    raise exception 'Nama siswa wajib diisi.';
  end if;

  insert into private.yg_student_nis_counter(singleton_id, last_value)
  values (1, 0)
  on conflict (singleton_id) do nothing;

  update private.yg_student_nis_counter
  set last_value = last_value + 1, updated_at = now()
  where singleton_id = 1 and last_value < 9999
  returning last_value into v_next;

  if v_next is null then
    raise exception 'Nomor NIS sudah mencapai batas YG9999.';
  end if;

  v_nis := 'YG' || lpad(v_next::text, 4, '0');
  v_data := (p_data - 'nis' - 'student_id')
    || jsonb_build_object('student_id', v_student_id);

  insert into private.yg_student_registry(student_id, current_nis)
  values (v_student_id, v_nis);

  insert into private.yg_student_nis_history(student_id, nis, reason)
  values (v_student_id, v_nis, 'Siswa baru melalui nomor otomatis');

  insert into public.app_docs(collection, id, data, updated_at)
  values ('students', v_nis, v_data, now());

  return jsonb_build_object('nis', v_nis, 'student_id', v_student_id);
end
$function$;

revoke all on function public.yg_create_student_with_next_nis(jsonb) from public, anon;
grant execute on function public.yg_create_student_with_next_nis(jsonb) to authenticated;

revoke all on function private.yg_bind_app_docs_student_identity() from public, anon, authenticated;
revoke all on function private.yg_bind_direct_student_identity() from public, anon, authenticated;
revoke all on function private.yg_retire_student_identity() from public, anon, authenticated;

comment on table private.yg_student_registry is
  'Identitas permanen siswa; current_nis adalah nomor yang sedang ditampilkan.';
comment on table private.yg_student_nis_history is
  'Riwayat seluruh NIS yang pernah dipasangkan dengan student_id.';
comment on function public.yg_create_student_with_next_nis(jsonb) is
  'Membuat profil siswa dengan NIS otomatis yang berurutan dan student_id permanen.';
)::integer between 1 and 11
    group by data->>'batchId', data->>'sourcePdfRow'
    having count(*) > 1
  ) then
    raise exception 'NIS renumber dibatalkan: terdapat nomor baris PDF ganda dalam Batch 1–11.';
  end if;
  if exists (
    with expected(batch_no, expected_count) as (
      values (1,7),(2,6),(3,7),(4,10),(5,9),(6,6),
             (7,16),(8,45),(9,37),(10,23),(11,25),(12,28)
    ),
    actual as (
      select substring(data->>'batchId' from '([0-9]+)
  if exists (
    select 1 from public.app_docs
    where collection = 'attendance'
      and id <> coalesce(data->>'date', '') || '_' || coalesce(data->>'nis', '')
  ) then
    raise exception 'NIS renumber dibatalkan: format ID dokumen absensi tidak sesuai pola tanggal_NIS.';
  end if;
  if exists (
    select 1
    from (
      select data->>'nis' as nis
      from public.app_docs
      where collection in ('attendance', 'grades')
      union all
      select nis from public.yg_discipline_scores
      union all
      select nis from public.yg_discipline_history
      union all
      select nis from public.yg_discipline_weekly_scores
      union all
      select nis from public.yg_student_notes
    ) refs
    where not exists (
      select 1 from public.app_docs s
      where s.collection = 'students' and s.id = refs.nis
    )
  ) then
    raise exception 'NIS renumber dibatalkan: ditemukan riwayat yang tidak terhubung ke profil siswa.';
  end if;
end
$$;

-- Build one deterministic map. Batch 1–11 follow sourcePdfRow; Batch 12
-- has no PDF row, so its students are ordered alphabetically by name.
create temporary table _yg_student_nis_renumber_map on commit drop as
with source as (
  select
    id as old_nis,
    data,
    substring(data->>'batchId' from '([0-9]+)$')::integer as batch_number,
    case
      when coalesce(data->>'sourcePdfRow', '') ~ '^[0-9]+$'
        then (data->>'sourcePdfRow')::integer
      else null
    end as pdf_row,
    gen_random_uuid() as student_id
  from public.app_docs
  where collection = 'students'
),
ranked as (
  select
    *,
    row_number() over (
      order by
        batch_number,
        case when pdf_row is null then 1 else 0 end,
        pdf_row nulls last,
        lower(btrim(data->>'name')) collate "C",
        old_nis
    ) as sequence_number
  from source
)
select
  old_nis,
  'YG' || lpad((9000 + sequence_number)::text, 4, '0') as temporary_nis,
  'YG' || lpad(sequence_number::text, 4, '0') as new_nis,
  student_id,
  sequence_number
from ranked;

create unique index on _yg_student_nis_renumber_map(old_nis);
create unique index on _yg_student_nis_renumber_map(temporary_nis);
create unique index on _yg_student_nis_renumber_map(new_nis);

do $$
begin
  if exists (
    select 1
    from _yg_student_nis_renumber_map m
    join public.app_docs d
      on d.collection = 'students' and d.id = m.temporary_nis
  ) then
    raise exception 'NIS renumber dibatalkan: ID sementara YG9001 dan seterusnya sudah digunakan.';
  end if;
end
$$;

-- Register immutable UUIDs against the current NIS before changing any key.
insert into private.yg_student_registry(student_id, current_nis)
select student_id, old_nis
from _yg_student_nis_renumber_map;

insert into private.yg_student_nis_history(student_id, nis, reason)
select student_id, old_nis, 'NIS sebelum penomoran ulang'
from _yg_student_nis_renumber_map;

-- Attach UUIDs to the student profiles and every existing history record.
update public.app_docs d
set data = coalesce(d.data, '{}'::jsonb) || jsonb_build_object('student_id', m.student_id)
from _yg_student_nis_renumber_map m
where d.collection = 'students' and d.id = m.old_nis;

update public.app_docs d
set data = coalesce(d.data, '{}'::jsonb) || jsonb_build_object('student_id', m.student_id)
from _yg_student_nis_renumber_map m
where d.collection in ('attendance', 'grades')
  and d.data->>'nis' = m.old_nis;

alter table public.yg_discipline_scores
  add column if not exists student_id uuid;
alter table public.yg_discipline_history
  add column if not exists student_id uuid;
alter table public.yg_discipline_weekly_scores
  add column if not exists student_id uuid;
alter table public.yg_student_notes
  add column if not exists student_id uuid;

update public.yg_discipline_scores t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_history t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_weekly_scores t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_student_notes t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

-- Phase 1: move every live NIS to unused temporary IDs. This avoids primary
-- key collisions because the target NIS range overlaps the old NIS range.
update private.yg_student_registry r
set current_nis = m.temporary_nis, updated_at = now()
from _yg_student_nis_renumber_map m
where r.student_id = m.student_id;

update public.app_docs d
set id = m.temporary_nis
from _yg_student_nis_renumber_map m
where d.collection = 'students' and d.id = m.old_nis;

update public.app_docs d
set
  id = (d.data->>'date') || '_' || m.temporary_nis,
  data = jsonb_set(d.data, '{nis}', to_jsonb(m.temporary_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'attendance' and d.data->>'nis' = m.old_nis;

update public.app_docs d
set data = jsonb_set(d.data, '{nis}', to_jsonb(m.temporary_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'grades' and d.data->>'nis' = m.old_nis;

update public.yg_discipline_scores t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_history t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_weekly_scores t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_student_notes t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

-- Phase 2: assign the final contiguous NIS sequence in Batch order.
update private.yg_student_registry r
set current_nis = m.new_nis, updated_at = now()
from _yg_student_nis_renumber_map m
where r.student_id = m.student_id;

update public.app_docs d
set id = m.new_nis
from _yg_student_nis_renumber_map m
where d.collection = 'students' and d.id = m.temporary_nis;

update public.app_docs d
set
  id = (d.data->>'date') || '_' || m.new_nis,
  data = jsonb_set(d.data, '{nis}', to_jsonb(m.new_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'attendance' and d.data->>'nis' = m.temporary_nis;

update public.app_docs d
set data = jsonb_set(d.data, '{nis}', to_jsonb(m.new_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'grades' and d.data->>'nis' = m.temporary_nis;

update public.yg_discipline_scores t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

update public.yg_discipline_history t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

update public.yg_discipline_weekly_scores t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

update public.yg_student_notes t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

-- Preserve both old and new labels in the private NIS history.
update private.yg_student_nis_history h
set retired_at = now()
from _yg_student_nis_renumber_map m
where h.student_id = m.student_id
  and h.nis = m.old_nis
  and h.retired_at is null;

insert into private.yg_student_nis_history(student_id, nis, reason)
select student_id, new_nis, 'Penomoran ulang berdasarkan Batch'
from _yg_student_nis_renumber_map;

-- The counter continues after the final assigned NIS; deleted NIS values
-- are never reused.
insert into private.yg_student_nis_counter(singleton_id, last_value)
select 1, count(*) from _yg_student_nis_renumber_map
on conflict (singleton_id) do update
set last_value = greatest(private.yg_student_nis_counter.last_value, excluded.last_value),
    updated_at = now();

-- Make all relational history tables refer to the immutable UUID as well.
alter table public.yg_discipline_scores
  alter column student_id set not null;
alter table public.yg_discipline_history
  alter column student_id set not null;
alter table public.yg_discipline_weekly_scores
  alter column student_id set not null;
alter table public.yg_student_notes
  alter column student_id set not null;

alter table public.yg_discipline_scores
  add constraint yg_discipline_scores_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;
alter table public.yg_discipline_history
  add constraint yg_discipline_history_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;
alter table public.yg_discipline_weekly_scores
  add constraint yg_discipline_weekly_scores_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;
alter table public.yg_student_notes
  add constraint yg_student_notes_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;

create index if not exists yg_discipline_scores_student_id_idx
  on public.yg_discipline_scores(student_id);
create index if not exists yg_discipline_history_student_id_idx
  on public.yg_discipline_history(student_id);
create index if not exists yg_discipline_weekly_scores_student_id_idx
  on public.yg_discipline_weekly_scores(student_id, week_start);
create index if not exists yg_student_notes_student_id_idx
  on public.yg_student_notes(student_id, created_at desc);

-- Keep the UUID binding in place for future student, attendance, and grade writes.
create or replace function private.yg_bind_app_docs_student_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_student_id uuid;
  v_deleted_at timestamptz;
  v_nis text;
begin
  if new.collection = 'students' then
    if tg_op = 'UPDATE'
       and old.collection = 'students'
       and old.id is distinct from new.id then
      raise exception 'NIS profil tidak dapat diubah langsung. Gunakan proses penomoran ulang yang menjaga identitas siswa.';
    end if;

    if new.id !~ '^YG[0-9]{4}$' then
      raise exception 'NIS tidak valid: gunakan format YG diikuti empat angka.';
    end if;

    select student_id, deleted_at
      into v_student_id, v_deleted_at
    from private.yg_student_registry
    where current_nis = new.id;

    if v_student_id is not null and v_deleted_at is not null then
      raise exception 'NIS ini sudah pernah dipakai dan tidak boleh digunakan kembali.';
    end if;

    if v_student_id is null then
      v_student_id := gen_random_uuid();
      insert into private.yg_student_registry(student_id, current_nis)
      values (v_student_id, new.id)
      on conflict (current_nis) do nothing;

      select student_id, deleted_at
        into v_student_id, v_deleted_at
      from private.yg_student_registry
      where current_nis = new.id;

      if v_deleted_at is not null then
        raise exception 'NIS ini sudah pernah dipakai dan tidak boleh digunakan kembali.';
      end if;

      insert into private.yg_student_nis_history(student_id, nis, reason)
      values (v_student_id, new.id, 'Siswa baru melalui aplikasi')
      on conflict (nis) where retired_at is null do nothing;

      insert into private.yg_student_nis_counter(singleton_id, last_value)
      values (1, substring(new.id from 3)::integer)
      on conflict (singleton_id) do update
        set last_value = greatest(private.yg_student_nis_counter.last_value, excluded.last_value),
            updated_at = now();
    end if;

    new.data := coalesce(new.data, '{}'::jsonb)
      || jsonb_build_object('student_id', v_student_id);
    return new;
  end if;

  if new.collection in ('attendance', 'grades') then
    v_nis := nullif(btrim(new.data->>'nis'), '');
    if v_nis is null then
      raise exception 'Riwayat absensi/nilai harus memiliki NIS siswa.';
    end if;

    select student_id into v_student_id
    from private.yg_student_registry
    where current_nis = v_nis and deleted_at is null;

    if v_student_id is null then
      raise exception 'NIS siswa tidak ditemukan atau sudah dinonaktifkan.';
    end if;

    new.data := coalesce(new.data, '{}'::jsonb)
      || jsonb_build_object('student_id', v_student_id);
  end if;

  return new;
end
$function$;

create trigger yg_bind_student_identity_app_docs
before insert or update of collection, id, data
on public.app_docs
for each row
when (new.collection in ('students', 'attendance', 'grades'))
execute function private.yg_bind_app_docs_student_identity();

-- Direct relational tables receive student_id from their current NIS.
create or replace function private.yg_bind_direct_student_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_student_id uuid;
begin
  select student_id into v_student_id
  from private.yg_student_registry
  where current_nis = new.nis and deleted_at is null;

  if v_student_id is null then
    raise exception 'NIS siswa tidak ditemukan atau sudah dinonaktifkan.';
  end if;

  new.student_id := v_student_id;
  return new;
end
$function$;

create trigger yg_bind_student_identity_discipline_scores
before insert or update of nis
on public.yg_discipline_scores
for each row execute function private.yg_bind_direct_student_identity();

create trigger yg_bind_student_identity_discipline_history
before insert or update of nis
on public.yg_discipline_history
for each row execute function private.yg_bind_direct_student_identity();

create trigger yg_bind_student_identity_discipline_weekly_scores
before insert or update of nis
on public.yg_discipline_weekly_scores
for each row execute function private.yg_bind_direct_student_identity();

create trigger yg_bind_student_identity_student_notes
before insert or update of nis
on public.yg_student_notes
for each row execute function private.yg_bind_direct_student_identity();

-- Retiring a profile marks the ID as historical and prevents NIS reuse.
create or replace function private.yg_retire_student_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_student_id uuid;
begin
  select student_id into v_student_id
  from private.yg_student_registry
  where current_nis = old.id;

  if v_student_id is not null then
    update private.yg_student_registry
    set deleted_at = now(), updated_at = now()
    where student_id = v_student_id and deleted_at is null;

    update private.yg_student_nis_history
    set retired_at = now()
    where student_id = v_student_id and nis = old.id and retired_at is null;
  end if;

  return old;
end
$function$;

create trigger yg_retire_student_identity_after_delete
after delete on public.app_docs
for each row
when (old.collection = 'students')
execute function private.yg_retire_student_identity();

-- New students receive the next NIS automatically. The RPC is the only
-- normal UI path for new profiles; authorization is checked server-side.
create or replace function public.yg_create_student_with_next_nis(p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth, pg_temp
as $function$
declare
  v_next integer;
  v_nis text;
  v_student_id uuid := gen_random_uuid();
  v_data jsonb;
begin
  if auth.uid() is null
     or not public.yg_is_active()
     or not public.yg_can_manage_students() then
    raise exception 'Tidak memiliki izin untuk menambahkan siswa.';
  end if;

  if jsonb_typeof(p_data) is distinct from 'object'
     or nullif(btrim(p_data->>'name'), '') is null then
    raise exception 'Nama siswa wajib diisi.';
  end if;

  insert into private.yg_student_nis_counter(singleton_id, last_value)
  values (1, 0)
  on conflict (singleton_id) do nothing;

  update private.yg_student_nis_counter
  set last_value = last_value + 1, updated_at = now()
  where singleton_id = 1 and last_value < 9999
  returning last_value into v_next;

  if v_next is null then
    raise exception 'Nomor NIS sudah mencapai batas YG9999.';
  end if;

  v_nis := 'YG' || lpad(v_next::text, 4, '0');
  v_data := (p_data - 'nis' - 'student_id')
    || jsonb_build_object('student_id', v_student_id);

  insert into private.yg_student_registry(student_id, current_nis)
  values (v_student_id, v_nis);

  insert into private.yg_student_nis_history(student_id, nis, reason)
  values (v_student_id, v_nis, 'Siswa baru melalui nomor otomatis');

  insert into public.app_docs(collection, id, data, updated_at)
  values ('students', v_nis, v_data, now());

  return jsonb_build_object('nis', v_nis, 'student_id', v_student_id);
end
$function$;

revoke all on function public.yg_create_student_with_next_nis(jsonb) from public, anon;
grant execute on function public.yg_create_student_with_next_nis(jsonb) to authenticated;

revoke all on function private.yg_bind_app_docs_student_identity() from public, anon, authenticated;
revoke all on function private.yg_bind_direct_student_identity() from public, anon, authenticated;
revoke all on function private.yg_retire_student_identity() from public, anon, authenticated;

comment on table private.yg_student_registry is
  'Identitas permanen siswa; current_nis adalah nomor yang sedang ditampilkan.';
comment on table private.yg_student_nis_history is
  'Riwayat seluruh NIS yang pernah dipasangkan dengan student_id.';
comment on function public.yg_create_student_with_next_nis(jsonb) is
  'Membuat profil siswa dengan NIS otomatis yang berurutan dan student_id permanen.';
)::integer as batch_no,
             count(*)::integer as actual_count
      from public.app_docs
      where collection = 'students'
      group by data->>'batchId'
    )
    select 1 from expected e left join actual a using (batch_no)
    where coalesce(a.actual_count, 0) <> e.expected_count
  ) or (
    select count(*) from public.app_docs where collection = 'students'
  ) <> 219 then
    raise exception 'NIS renumber dibatalkan: komposisi Batch berubah dari pemetaan yang diverifikasi (219 siswa).';
  end if;
  if (
    select count(*) = 191
       and count(distinct (data->>'sourcePdfRow')::integer) = 191
       and min((data->>'sourcePdfRow')::integer) = 1
       and max((data->>'sourcePdfRow')::integer) = 191
    from public.app_docs
    where collection = 'students'
      and substring(data->>'batchId' from '([0-9]+)
  if exists (
    select 1 from public.app_docs
    where collection = 'attendance'
      and id <> coalesce(data->>'date', '') || '_' || coalesce(data->>'nis', '')
  ) then
    raise exception 'NIS renumber dibatalkan: format ID dokumen absensi tidak sesuai pola tanggal_NIS.';
  end if;
  if exists (
    select 1
    from (
      select data->>'nis' as nis
      from public.app_docs
      where collection in ('attendance', 'grades')
      union all
      select nis from public.yg_discipline_scores
      union all
      select nis from public.yg_discipline_history
      union all
      select nis from public.yg_discipline_weekly_scores
      union all
      select nis from public.yg_student_notes
    ) refs
    where not exists (
      select 1 from public.app_docs s
      where s.collection = 'students' and s.id = refs.nis
    )
  ) then
    raise exception 'NIS renumber dibatalkan: ditemukan riwayat yang tidak terhubung ke profil siswa.';
  end if;
end
$$;

-- Build one deterministic map. Batch 1–11 follow sourcePdfRow; Batch 12
-- has no PDF row, so its students are ordered alphabetically by name.
create temporary table _yg_student_nis_renumber_map on commit drop as
with source as (
  select
    id as old_nis,
    data,
    substring(data->>'batchId' from '([0-9]+)$')::integer as batch_number,
    case
      when coalesce(data->>'sourcePdfRow', '') ~ '^[0-9]+$'
        then (data->>'sourcePdfRow')::integer
      else null
    end as pdf_row,
    gen_random_uuid() as student_id
  from public.app_docs
  where collection = 'students'
),
ranked as (
  select
    *,
    row_number() over (
      order by
        batch_number,
        case when pdf_row is null then 1 else 0 end,
        pdf_row nulls last,
        lower(btrim(data->>'name')) collate "C",
        old_nis
    ) as sequence_number
  from source
)
select
  old_nis,
  'YG' || lpad((9000 + sequence_number)::text, 4, '0') as temporary_nis,
  'YG' || lpad(sequence_number::text, 4, '0') as new_nis,
  student_id,
  sequence_number
from ranked;

create unique index on _yg_student_nis_renumber_map(old_nis);
create unique index on _yg_student_nis_renumber_map(temporary_nis);
create unique index on _yg_student_nis_renumber_map(new_nis);

do $$
begin
  if exists (
    select 1
    from _yg_student_nis_renumber_map m
    join public.app_docs d
      on d.collection = 'students' and d.id = m.temporary_nis
  ) then
    raise exception 'NIS renumber dibatalkan: ID sementara YG9001 dan seterusnya sudah digunakan.';
  end if;
end
$$;

-- Register immutable UUIDs against the current NIS before changing any key.
insert into private.yg_student_registry(student_id, current_nis)
select student_id, old_nis
from _yg_student_nis_renumber_map;

insert into private.yg_student_nis_history(student_id, nis, reason)
select student_id, old_nis, 'NIS sebelum penomoran ulang'
from _yg_student_nis_renumber_map;

-- Attach UUIDs to the student profiles and every existing history record.
update public.app_docs d
set data = coalesce(d.data, '{}'::jsonb) || jsonb_build_object('student_id', m.student_id)
from _yg_student_nis_renumber_map m
where d.collection = 'students' and d.id = m.old_nis;

update public.app_docs d
set data = coalesce(d.data, '{}'::jsonb) || jsonb_build_object('student_id', m.student_id)
from _yg_student_nis_renumber_map m
where d.collection in ('attendance', 'grades')
  and d.data->>'nis' = m.old_nis;

alter table public.yg_discipline_scores
  add column if not exists student_id uuid;
alter table public.yg_discipline_history
  add column if not exists student_id uuid;
alter table public.yg_discipline_weekly_scores
  add column if not exists student_id uuid;
alter table public.yg_student_notes
  add column if not exists student_id uuid;

update public.yg_discipline_scores t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_history t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_weekly_scores t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_student_notes t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

-- Phase 1: move every live NIS to unused temporary IDs. This avoids primary
-- key collisions because the target NIS range overlaps the old NIS range.
update private.yg_student_registry r
set current_nis = m.temporary_nis, updated_at = now()
from _yg_student_nis_renumber_map m
where r.student_id = m.student_id;

update public.app_docs d
set id = m.temporary_nis
from _yg_student_nis_renumber_map m
where d.collection = 'students' and d.id = m.old_nis;

update public.app_docs d
set
  id = (d.data->>'date') || '_' || m.temporary_nis,
  data = jsonb_set(d.data, '{nis}', to_jsonb(m.temporary_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'attendance' and d.data->>'nis' = m.old_nis;

update public.app_docs d
set data = jsonb_set(d.data, '{nis}', to_jsonb(m.temporary_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'grades' and d.data->>'nis' = m.old_nis;

update public.yg_discipline_scores t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_history t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_weekly_scores t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_student_notes t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

-- Phase 2: assign the final contiguous NIS sequence in Batch order.
update private.yg_student_registry r
set current_nis = m.new_nis, updated_at = now()
from _yg_student_nis_renumber_map m
where r.student_id = m.student_id;

update public.app_docs d
set id = m.new_nis
from _yg_student_nis_renumber_map m
where d.collection = 'students' and d.id = m.temporary_nis;

update public.app_docs d
set
  id = (d.data->>'date') || '_' || m.new_nis,
  data = jsonb_set(d.data, '{nis}', to_jsonb(m.new_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'attendance' and d.data->>'nis' = m.temporary_nis;

update public.app_docs d
set data = jsonb_set(d.data, '{nis}', to_jsonb(m.new_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'grades' and d.data->>'nis' = m.temporary_nis;

update public.yg_discipline_scores t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

update public.yg_discipline_history t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

update public.yg_discipline_weekly_scores t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

update public.yg_student_notes t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

-- Preserve both old and new labels in the private NIS history.
update private.yg_student_nis_history h
set retired_at = now()
from _yg_student_nis_renumber_map m
where h.student_id = m.student_id
  and h.nis = m.old_nis
  and h.retired_at is null;

insert into private.yg_student_nis_history(student_id, nis, reason)
select student_id, new_nis, 'Penomoran ulang berdasarkan Batch'
from _yg_student_nis_renumber_map;

-- The counter continues after the final assigned NIS; deleted NIS values
-- are never reused.
insert into private.yg_student_nis_counter(singleton_id, last_value)
select 1, count(*) from _yg_student_nis_renumber_map
on conflict (singleton_id) do update
set last_value = greatest(private.yg_student_nis_counter.last_value, excluded.last_value),
    updated_at = now();

-- Make all relational history tables refer to the immutable UUID as well.
alter table public.yg_discipline_scores
  alter column student_id set not null;
alter table public.yg_discipline_history
  alter column student_id set not null;
alter table public.yg_discipline_weekly_scores
  alter column student_id set not null;
alter table public.yg_student_notes
  alter column student_id set not null;

alter table public.yg_discipline_scores
  add constraint yg_discipline_scores_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;
alter table public.yg_discipline_history
  add constraint yg_discipline_history_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;
alter table public.yg_discipline_weekly_scores
  add constraint yg_discipline_weekly_scores_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;
alter table public.yg_student_notes
  add constraint yg_student_notes_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;

create index if not exists yg_discipline_scores_student_id_idx
  on public.yg_discipline_scores(student_id);
create index if not exists yg_discipline_history_student_id_idx
  on public.yg_discipline_history(student_id);
create index if not exists yg_discipline_weekly_scores_student_id_idx
  on public.yg_discipline_weekly_scores(student_id, week_start);
create index if not exists yg_student_notes_student_id_idx
  on public.yg_student_notes(student_id, created_at desc);

-- Keep the UUID binding in place for future student, attendance, and grade writes.
create or replace function private.yg_bind_app_docs_student_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_student_id uuid;
  v_deleted_at timestamptz;
  v_nis text;
begin
  if new.collection = 'students' then
    if tg_op = 'UPDATE'
       and old.collection = 'students'
       and old.id is distinct from new.id then
      raise exception 'NIS profil tidak dapat diubah langsung. Gunakan proses penomoran ulang yang menjaga identitas siswa.';
    end if;

    if new.id !~ '^YG[0-9]{4}$' then
      raise exception 'NIS tidak valid: gunakan format YG diikuti empat angka.';
    end if;

    select student_id, deleted_at
      into v_student_id, v_deleted_at
    from private.yg_student_registry
    where current_nis = new.id;

    if v_student_id is not null and v_deleted_at is not null then
      raise exception 'NIS ini sudah pernah dipakai dan tidak boleh digunakan kembali.';
    end if;

    if v_student_id is null then
      v_student_id := gen_random_uuid();
      insert into private.yg_student_registry(student_id, current_nis)
      values (v_student_id, new.id)
      on conflict (current_nis) do nothing;

      select student_id, deleted_at
        into v_student_id, v_deleted_at
      from private.yg_student_registry
      where current_nis = new.id;

      if v_deleted_at is not null then
        raise exception 'NIS ini sudah pernah dipakai dan tidak boleh digunakan kembali.';
      end if;

      insert into private.yg_student_nis_history(student_id, nis, reason)
      values (v_student_id, new.id, 'Siswa baru melalui aplikasi')
      on conflict (nis) where retired_at is null do nothing;

      insert into private.yg_student_nis_counter(singleton_id, last_value)
      values (1, substring(new.id from 3)::integer)
      on conflict (singleton_id) do update
        set last_value = greatest(private.yg_student_nis_counter.last_value, excluded.last_value),
            updated_at = now();
    end if;

    new.data := coalesce(new.data, '{}'::jsonb)
      || jsonb_build_object('student_id', v_student_id);
    return new;
  end if;

  if new.collection in ('attendance', 'grades') then
    v_nis := nullif(btrim(new.data->>'nis'), '');
    if v_nis is null then
      raise exception 'Riwayat absensi/nilai harus memiliki NIS siswa.';
    end if;

    select student_id into v_student_id
    from private.yg_student_registry
    where current_nis = v_nis and deleted_at is null;

    if v_student_id is null then
      raise exception 'NIS siswa tidak ditemukan atau sudah dinonaktifkan.';
    end if;

    new.data := coalesce(new.data, '{}'::jsonb)
      || jsonb_build_object('student_id', v_student_id);
  end if;

  return new;
end
$function$;

create trigger yg_bind_student_identity_app_docs
before insert or update of collection, id, data
on public.app_docs
for each row
when (new.collection in ('students', 'attendance', 'grades'))
execute function private.yg_bind_app_docs_student_identity();

-- Direct relational tables receive student_id from their current NIS.
create or replace function private.yg_bind_direct_student_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_student_id uuid;
begin
  select student_id into v_student_id
  from private.yg_student_registry
  where current_nis = new.nis and deleted_at is null;

  if v_student_id is null then
    raise exception 'NIS siswa tidak ditemukan atau sudah dinonaktifkan.';
  end if;

  new.student_id := v_student_id;
  return new;
end
$function$;

create trigger yg_bind_student_identity_discipline_scores
before insert or update of nis
on public.yg_discipline_scores
for each row execute function private.yg_bind_direct_student_identity();

create trigger yg_bind_student_identity_discipline_history
before insert or update of nis
on public.yg_discipline_history
for each row execute function private.yg_bind_direct_student_identity();

create trigger yg_bind_student_identity_discipline_weekly_scores
before insert or update of nis
on public.yg_discipline_weekly_scores
for each row execute function private.yg_bind_direct_student_identity();

create trigger yg_bind_student_identity_student_notes
before insert or update of nis
on public.yg_student_notes
for each row execute function private.yg_bind_direct_student_identity();

-- Retiring a profile marks the ID as historical and prevents NIS reuse.
create or replace function private.yg_retire_student_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_student_id uuid;
begin
  select student_id into v_student_id
  from private.yg_student_registry
  where current_nis = old.id;

  if v_student_id is not null then
    update private.yg_student_registry
    set deleted_at = now(), updated_at = now()
    where student_id = v_student_id and deleted_at is null;

    update private.yg_student_nis_history
    set retired_at = now()
    where student_id = v_student_id and nis = old.id and retired_at is null;
  end if;

  return old;
end
$function$;

create trigger yg_retire_student_identity_after_delete
after delete on public.app_docs
for each row
when (old.collection = 'students')
execute function private.yg_retire_student_identity();

-- New students receive the next NIS automatically. The RPC is the only
-- normal UI path for new profiles; authorization is checked server-side.
create or replace function public.yg_create_student_with_next_nis(p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth, pg_temp
as $function$
declare
  v_next integer;
  v_nis text;
  v_student_id uuid := gen_random_uuid();
  v_data jsonb;
begin
  if auth.uid() is null
     or not public.yg_is_active()
     or not public.yg_can_manage_students() then
    raise exception 'Tidak memiliki izin untuk menambahkan siswa.';
  end if;

  if jsonb_typeof(p_data) is distinct from 'object'
     or nullif(btrim(p_data->>'name'), '') is null then
    raise exception 'Nama siswa wajib diisi.';
  end if;

  insert into private.yg_student_nis_counter(singleton_id, last_value)
  values (1, 0)
  on conflict (singleton_id) do nothing;

  update private.yg_student_nis_counter
  set last_value = last_value + 1, updated_at = now()
  where singleton_id = 1 and last_value < 9999
  returning last_value into v_next;

  if v_next is null then
    raise exception 'Nomor NIS sudah mencapai batas YG9999.';
  end if;

  v_nis := 'YG' || lpad(v_next::text, 4, '0');
  v_data := (p_data - 'nis' - 'student_id')
    || jsonb_build_object('student_id', v_student_id);

  insert into private.yg_student_registry(student_id, current_nis)
  values (v_student_id, v_nis);

  insert into private.yg_student_nis_history(student_id, nis, reason)
  values (v_student_id, v_nis, 'Siswa baru melalui nomor otomatis');

  insert into public.app_docs(collection, id, data, updated_at)
  values ('students', v_nis, v_data, now());

  return jsonb_build_object('nis', v_nis, 'student_id', v_student_id);
end
$function$;

revoke all on function public.yg_create_student_with_next_nis(jsonb) from public, anon;
grant execute on function public.yg_create_student_with_next_nis(jsonb) to authenticated;

revoke all on function private.yg_bind_app_docs_student_identity() from public, anon, authenticated;
revoke all on function private.yg_bind_direct_student_identity() from public, anon, authenticated;
revoke all on function private.yg_retire_student_identity() from public, anon, authenticated;

comment on table private.yg_student_registry is
  'Identitas permanen siswa; current_nis adalah nomor yang sedang ditampilkan.';
comment on table private.yg_student_nis_history is
  'Riwayat seluruh NIS yang pernah dipasangkan dengan student_id.';
comment on function public.yg_create_student_with_next_nis(jsonb) is
  'Membuat profil siswa dengan NIS otomatis yang berurutan dan student_id permanen.';
)::integer between 1 and 11
  ) is not true then
    raise exception 'NIS renumber dibatalkan: urutan PDF Batch 1–11 harus lengkap 1–191.';
  end if;
  if exists (
    select 1 from public.app_docs
    where collection = 'students'
      and substring(data->>'batchId' from '([0-9]+)
  if exists (
    select 1 from public.app_docs
    where collection = 'attendance'
      and id <> coalesce(data->>'date', '') || '_' || coalesce(data->>'nis', '')
  ) then
    raise exception 'NIS renumber dibatalkan: format ID dokumen absensi tidak sesuai pola tanggal_NIS.';
  end if;
  if exists (
    select 1
    from (
      select data->>'nis' as nis
      from public.app_docs
      where collection in ('attendance', 'grades')
      union all
      select nis from public.yg_discipline_scores
      union all
      select nis from public.yg_discipline_history
      union all
      select nis from public.yg_discipline_weekly_scores
      union all
      select nis from public.yg_student_notes
    ) refs
    where not exists (
      select 1 from public.app_docs s
      where s.collection = 'students' and s.id = refs.nis
    )
  ) then
    raise exception 'NIS renumber dibatalkan: ditemukan riwayat yang tidak terhubung ke profil siswa.';
  end if;
end
$$;

-- Build one deterministic map. Batch 1–11 follow sourcePdfRow; Batch 12
-- has no PDF row, so its students are ordered alphabetically by name.
create temporary table _yg_student_nis_renumber_map on commit drop as
with source as (
  select
    id as old_nis,
    data,
    substring(data->>'batchId' from '([0-9]+)$')::integer as batch_number,
    case
      when coalesce(data->>'sourcePdfRow', '') ~ '^[0-9]+$'
        then (data->>'sourcePdfRow')::integer
      else null
    end as pdf_row,
    gen_random_uuid() as student_id
  from public.app_docs
  where collection = 'students'
),
ranked as (
  select
    *,
    row_number() over (
      order by
        batch_number,
        case when pdf_row is null then 1 else 0 end,
        pdf_row nulls last,
        lower(btrim(data->>'name')) collate "C",
        old_nis
    ) as sequence_number
  from source
)
select
  old_nis,
  'YG' || lpad((9000 + sequence_number)::text, 4, '0') as temporary_nis,
  'YG' || lpad(sequence_number::text, 4, '0') as new_nis,
  student_id,
  sequence_number
from ranked;

create unique index on _yg_student_nis_renumber_map(old_nis);
create unique index on _yg_student_nis_renumber_map(temporary_nis);
create unique index on _yg_student_nis_renumber_map(new_nis);

do $$
begin
  if exists (
    select 1
    from _yg_student_nis_renumber_map m
    join public.app_docs d
      on d.collection = 'students' and d.id = m.temporary_nis
  ) then
    raise exception 'NIS renumber dibatalkan: ID sementara YG9001 dan seterusnya sudah digunakan.';
  end if;
end
$$;

-- Register immutable UUIDs against the current NIS before changing any key.
insert into private.yg_student_registry(student_id, current_nis)
select student_id, old_nis
from _yg_student_nis_renumber_map;

insert into private.yg_student_nis_history(student_id, nis, reason)
select student_id, old_nis, 'NIS sebelum penomoran ulang'
from _yg_student_nis_renumber_map;

-- Attach UUIDs to the student profiles and every existing history record.
update public.app_docs d
set data = coalesce(d.data, '{}'::jsonb) || jsonb_build_object('student_id', m.student_id)
from _yg_student_nis_renumber_map m
where d.collection = 'students' and d.id = m.old_nis;

update public.app_docs d
set data = coalesce(d.data, '{}'::jsonb) || jsonb_build_object('student_id', m.student_id)
from _yg_student_nis_renumber_map m
where d.collection in ('attendance', 'grades')
  and d.data->>'nis' = m.old_nis;

alter table public.yg_discipline_scores
  add column if not exists student_id uuid;
alter table public.yg_discipline_history
  add column if not exists student_id uuid;
alter table public.yg_discipline_weekly_scores
  add column if not exists student_id uuid;
alter table public.yg_student_notes
  add column if not exists student_id uuid;

update public.yg_discipline_scores t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_history t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_weekly_scores t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_student_notes t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

-- Phase 1: move every live NIS to unused temporary IDs. This avoids primary
-- key collisions because the target NIS range overlaps the old NIS range.
update private.yg_student_registry r
set current_nis = m.temporary_nis, updated_at = now()
from _yg_student_nis_renumber_map m
where r.student_id = m.student_id;

update public.app_docs d
set id = m.temporary_nis
from _yg_student_nis_renumber_map m
where d.collection = 'students' and d.id = m.old_nis;

update public.app_docs d
set
  id = (d.data->>'date') || '_' || m.temporary_nis,
  data = jsonb_set(d.data, '{nis}', to_jsonb(m.temporary_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'attendance' and d.data->>'nis' = m.old_nis;

update public.app_docs d
set data = jsonb_set(d.data, '{nis}', to_jsonb(m.temporary_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'grades' and d.data->>'nis' = m.old_nis;

update public.yg_discipline_scores t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_history t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_weekly_scores t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_student_notes t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

-- Phase 2: assign the final contiguous NIS sequence in Batch order.
update private.yg_student_registry r
set current_nis = m.new_nis, updated_at = now()
from _yg_student_nis_renumber_map m
where r.student_id = m.student_id;

update public.app_docs d
set id = m.new_nis
from _yg_student_nis_renumber_map m
where d.collection = 'students' and d.id = m.temporary_nis;

update public.app_docs d
set
  id = (d.data->>'date') || '_' || m.new_nis,
  data = jsonb_set(d.data, '{nis}', to_jsonb(m.new_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'attendance' and d.data->>'nis' = m.temporary_nis;

update public.app_docs d
set data = jsonb_set(d.data, '{nis}', to_jsonb(m.new_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'grades' and d.data->>'nis' = m.temporary_nis;

update public.yg_discipline_scores t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

update public.yg_discipline_history t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

update public.yg_discipline_weekly_scores t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

update public.yg_student_notes t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

-- Preserve both old and new labels in the private NIS history.
update private.yg_student_nis_history h
set retired_at = now()
from _yg_student_nis_renumber_map m
where h.student_id = m.student_id
  and h.nis = m.old_nis
  and h.retired_at is null;

insert into private.yg_student_nis_history(student_id, nis, reason)
select student_id, new_nis, 'Penomoran ulang berdasarkan Batch'
from _yg_student_nis_renumber_map;

-- The counter continues after the final assigned NIS; deleted NIS values
-- are never reused.
insert into private.yg_student_nis_counter(singleton_id, last_value)
select 1, count(*) from _yg_student_nis_renumber_map
on conflict (singleton_id) do update
set last_value = greatest(private.yg_student_nis_counter.last_value, excluded.last_value),
    updated_at = now();

-- Make all relational history tables refer to the immutable UUID as well.
alter table public.yg_discipline_scores
  alter column student_id set not null;
alter table public.yg_discipline_history
  alter column student_id set not null;
alter table public.yg_discipline_weekly_scores
  alter column student_id set not null;
alter table public.yg_student_notes
  alter column student_id set not null;

alter table public.yg_discipline_scores
  add constraint yg_discipline_scores_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;
alter table public.yg_discipline_history
  add constraint yg_discipline_history_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;
alter table public.yg_discipline_weekly_scores
  add constraint yg_discipline_weekly_scores_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;
alter table public.yg_student_notes
  add constraint yg_student_notes_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;

create index if not exists yg_discipline_scores_student_id_idx
  on public.yg_discipline_scores(student_id);
create index if not exists yg_discipline_history_student_id_idx
  on public.yg_discipline_history(student_id);
create index if not exists yg_discipline_weekly_scores_student_id_idx
  on public.yg_discipline_weekly_scores(student_id, week_start);
create index if not exists yg_student_notes_student_id_idx
  on public.yg_student_notes(student_id, created_at desc);

-- Keep the UUID binding in place for future student, attendance, and grade writes.
create or replace function private.yg_bind_app_docs_student_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_student_id uuid;
  v_deleted_at timestamptz;
  v_nis text;
begin
  if new.collection = 'students' then
    if tg_op = 'UPDATE'
       and old.collection = 'students'
       and old.id is distinct from new.id then
      raise exception 'NIS profil tidak dapat diubah langsung. Gunakan proses penomoran ulang yang menjaga identitas siswa.';
    end if;

    if new.id !~ '^YG[0-9]{4}$' then
      raise exception 'NIS tidak valid: gunakan format YG diikuti empat angka.';
    end if;

    select student_id, deleted_at
      into v_student_id, v_deleted_at
    from private.yg_student_registry
    where current_nis = new.id;

    if v_student_id is not null and v_deleted_at is not null then
      raise exception 'NIS ini sudah pernah dipakai dan tidak boleh digunakan kembali.';
    end if;

    if v_student_id is null then
      v_student_id := gen_random_uuid();
      insert into private.yg_student_registry(student_id, current_nis)
      values (v_student_id, new.id)
      on conflict (current_nis) do nothing;

      select student_id, deleted_at
        into v_student_id, v_deleted_at
      from private.yg_student_registry
      where current_nis = new.id;

      if v_deleted_at is not null then
        raise exception 'NIS ini sudah pernah dipakai dan tidak boleh digunakan kembali.';
      end if;

      insert into private.yg_student_nis_history(student_id, nis, reason)
      values (v_student_id, new.id, 'Siswa baru melalui aplikasi')
      on conflict (nis) where retired_at is null do nothing;

      insert into private.yg_student_nis_counter(singleton_id, last_value)
      values (1, substring(new.id from 3)::integer)
      on conflict (singleton_id) do update
        set last_value = greatest(private.yg_student_nis_counter.last_value, excluded.last_value),
            updated_at = now();
    end if;

    new.data := coalesce(new.data, '{}'::jsonb)
      || jsonb_build_object('student_id', v_student_id);
    return new;
  end if;

  if new.collection in ('attendance', 'grades') then
    v_nis := nullif(btrim(new.data->>'nis'), '');
    if v_nis is null then
      raise exception 'Riwayat absensi/nilai harus memiliki NIS siswa.';
    end if;

    select student_id into v_student_id
    from private.yg_student_registry
    where current_nis = v_nis and deleted_at is null;

    if v_student_id is null then
      raise exception 'NIS siswa tidak ditemukan atau sudah dinonaktifkan.';
    end if;

    new.data := coalesce(new.data, '{}'::jsonb)
      || jsonb_build_object('student_id', v_student_id);
  end if;

  return new;
end
$function$;

create trigger yg_bind_student_identity_app_docs
before insert or update of collection, id, data
on public.app_docs
for each row
when (new.collection in ('students', 'attendance', 'grades'))
execute function private.yg_bind_app_docs_student_identity();

-- Direct relational tables receive student_id from their current NIS.
create or replace function private.yg_bind_direct_student_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_student_id uuid;
begin
  select student_id into v_student_id
  from private.yg_student_registry
  where current_nis = new.nis and deleted_at is null;

  if v_student_id is null then
    raise exception 'NIS siswa tidak ditemukan atau sudah dinonaktifkan.';
  end if;

  new.student_id := v_student_id;
  return new;
end
$function$;

create trigger yg_bind_student_identity_discipline_scores
before insert or update of nis
on public.yg_discipline_scores
for each row execute function private.yg_bind_direct_student_identity();

create trigger yg_bind_student_identity_discipline_history
before insert or update of nis
on public.yg_discipline_history
for each row execute function private.yg_bind_direct_student_identity();

create trigger yg_bind_student_identity_discipline_weekly_scores
before insert or update of nis
on public.yg_discipline_weekly_scores
for each row execute function private.yg_bind_direct_student_identity();

create trigger yg_bind_student_identity_student_notes
before insert or update of nis
on public.yg_student_notes
for each row execute function private.yg_bind_direct_student_identity();

-- Retiring a profile marks the ID as historical and prevents NIS reuse.
create or replace function private.yg_retire_student_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_student_id uuid;
begin
  select student_id into v_student_id
  from private.yg_student_registry
  where current_nis = old.id;

  if v_student_id is not null then
    update private.yg_student_registry
    set deleted_at = now(), updated_at = now()
    where student_id = v_student_id and deleted_at is null;

    update private.yg_student_nis_history
    set retired_at = now()
    where student_id = v_student_id and nis = old.id and retired_at is null;
  end if;

  return old;
end
$function$;

create trigger yg_retire_student_identity_after_delete
after delete on public.app_docs
for each row
when (old.collection = 'students')
execute function private.yg_retire_student_identity();

-- New students receive the next NIS automatically. The RPC is the only
-- normal UI path for new profiles; authorization is checked server-side.
create or replace function public.yg_create_student_with_next_nis(p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth, pg_temp
as $function$
declare
  v_next integer;
  v_nis text;
  v_student_id uuid := gen_random_uuid();
  v_data jsonb;
begin
  if auth.uid() is null
     or not public.yg_is_active()
     or not public.yg_can_manage_students() then
    raise exception 'Tidak memiliki izin untuk menambahkan siswa.';
  end if;

  if jsonb_typeof(p_data) is distinct from 'object'
     or nullif(btrim(p_data->>'name'), '') is null then
    raise exception 'Nama siswa wajib diisi.';
  end if;

  insert into private.yg_student_nis_counter(singleton_id, last_value)
  values (1, 0)
  on conflict (singleton_id) do nothing;

  update private.yg_student_nis_counter
  set last_value = last_value + 1, updated_at = now()
  where singleton_id = 1 and last_value < 9999
  returning last_value into v_next;

  if v_next is null then
    raise exception 'Nomor NIS sudah mencapai batas YG9999.';
  end if;

  v_nis := 'YG' || lpad(v_next::text, 4, '0');
  v_data := (p_data - 'nis' - 'student_id')
    || jsonb_build_object('student_id', v_student_id);

  insert into private.yg_student_registry(student_id, current_nis)
  values (v_student_id, v_nis);

  insert into private.yg_student_nis_history(student_id, nis, reason)
  values (v_student_id, v_nis, 'Siswa baru melalui nomor otomatis');

  insert into public.app_docs(collection, id, data, updated_at)
  values ('students', v_nis, v_data, now());

  return jsonb_build_object('nis', v_nis, 'student_id', v_student_id);
end
$function$;

revoke all on function public.yg_create_student_with_next_nis(jsonb) from public, anon;
grant execute on function public.yg_create_student_with_next_nis(jsonb) to authenticated;

revoke all on function private.yg_bind_app_docs_student_identity() from public, anon, authenticated;
revoke all on function private.yg_bind_direct_student_identity() from public, anon, authenticated;
revoke all on function private.yg_retire_student_identity() from public, anon, authenticated;

comment on table private.yg_student_registry is
  'Identitas permanen siswa; current_nis adalah nomor yang sedang ditampilkan.';
comment on table private.yg_student_nis_history is
  'Riwayat seluruh NIS yang pernah dipasangkan dengan student_id.';
comment on function public.yg_create_student_with_next_nis(jsonb) is
  'Membuat profil siswa dengan NIS otomatis yang berurutan dan student_id permanen.';
)::integer = 12
      and nullif(btrim(data->>'sourcePdfRow'), '') is not null
  ) then
    raise exception 'NIS renumber dibatalkan: Batch 12 harus diurutkan berdasarkan nama.';
  end if;
  if exists (
    select 1 from public.app_docs
    where collection = 'attendance'
      and id <> coalesce(data->>'date', '') || '_' || coalesce(data->>'nis', '')
  ) then
    raise exception 'NIS renumber dibatalkan: format ID dokumen absensi tidak sesuai pola tanggal_NIS.';
  end if;
  if exists (
    select 1
    from (
      select data->>'nis' as nis
      from public.app_docs
      where collection in ('attendance', 'grades')
      union all
      select nis from public.yg_discipline_scores
      union all
      select nis from public.yg_discipline_history
      union all
      select nis from public.yg_discipline_weekly_scores
      union all
      select nis from public.yg_student_notes
    ) refs
    where not exists (
      select 1 from public.app_docs s
      where s.collection = 'students' and s.id = refs.nis
    )
  ) then
    raise exception 'NIS renumber dibatalkan: ditemukan riwayat yang tidak terhubung ke profil siswa.';
  end if;
end
$$;

-- Build one deterministic map. Batch 1–11 follow sourcePdfRow; Batch 12
-- has no PDF row, so its students are ordered alphabetically by name.
create temporary table _yg_student_nis_renumber_map on commit drop as
with source as (
  select
    id as old_nis,
    data,
    substring(data->>'batchId' from '([0-9]+)$')::integer as batch_number,
    case
      when coalesce(data->>'sourcePdfRow', '') ~ '^[0-9]+$'
        then (data->>'sourcePdfRow')::integer
      else null
    end as pdf_row,
    gen_random_uuid() as student_id
  from public.app_docs
  where collection = 'students'
),
ranked as (
  select
    *,
    row_number() over (
      order by
        batch_number,
        case when pdf_row is null then 1 else 0 end,
        pdf_row nulls last,
        lower(btrim(data->>'name')) collate "C",
        old_nis
    ) as sequence_number
  from source
)
select
  old_nis,
  'YG' || lpad((9000 + sequence_number)::text, 4, '0') as temporary_nis,
  'YG' || lpad(sequence_number::text, 4, '0') as new_nis,
  student_id,
  sequence_number
from ranked;

create unique index on _yg_student_nis_renumber_map(old_nis);
create unique index on _yg_student_nis_renumber_map(temporary_nis);
create unique index on _yg_student_nis_renumber_map(new_nis);

do $$
begin
  if exists (
    select 1
    from _yg_student_nis_renumber_map m
    join public.app_docs d
      on d.collection = 'students' and d.id = m.temporary_nis
  ) then
    raise exception 'NIS renumber dibatalkan: ID sementara YG9001 dan seterusnya sudah digunakan.';
  end if;
end
$$;

-- Register immutable UUIDs against the current NIS before changing any key.
insert into private.yg_student_registry(student_id, current_nis)
select student_id, old_nis
from _yg_student_nis_renumber_map;

insert into private.yg_student_nis_history(student_id, nis, reason)
select student_id, old_nis, 'NIS sebelum penomoran ulang'
from _yg_student_nis_renumber_map;

-- Attach UUIDs to the student profiles and every existing history record.
update public.app_docs d
set data = coalesce(d.data, '{}'::jsonb) || jsonb_build_object('student_id', m.student_id)
from _yg_student_nis_renumber_map m
where d.collection = 'students' and d.id = m.old_nis;

update public.app_docs d
set data = coalesce(d.data, '{}'::jsonb) || jsonb_build_object('student_id', m.student_id)
from _yg_student_nis_renumber_map m
where d.collection in ('attendance', 'grades')
  and d.data->>'nis' = m.old_nis;

alter table public.yg_discipline_scores
  add column if not exists student_id uuid;
alter table public.yg_discipline_history
  add column if not exists student_id uuid;
alter table public.yg_discipline_weekly_scores
  add column if not exists student_id uuid;
alter table public.yg_student_notes
  add column if not exists student_id uuid;

update public.yg_discipline_scores t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_history t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_weekly_scores t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_student_notes t
set student_id = m.student_id
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

-- Phase 1: move every live NIS to unused temporary IDs. This avoids primary
-- key collisions because the target NIS range overlaps the old NIS range.
update private.yg_student_registry r
set current_nis = m.temporary_nis, updated_at = now()
from _yg_student_nis_renumber_map m
where r.student_id = m.student_id;

update public.app_docs d
set id = m.temporary_nis
from _yg_student_nis_renumber_map m
where d.collection = 'students' and d.id = m.old_nis;

update public.app_docs d
set
  id = (d.data->>'date') || '_' || m.temporary_nis,
  data = jsonb_set(d.data, '{nis}', to_jsonb(m.temporary_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'attendance' and d.data->>'nis' = m.old_nis;

update public.app_docs d
set data = jsonb_set(d.data, '{nis}', to_jsonb(m.temporary_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'grades' and d.data->>'nis' = m.old_nis;

update public.yg_discipline_scores t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_history t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_discipline_weekly_scores t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

update public.yg_student_notes t
set nis = m.temporary_nis
from _yg_student_nis_renumber_map m
where t.nis = m.old_nis;

-- Phase 2: assign the final contiguous NIS sequence in Batch order.
update private.yg_student_registry r
set current_nis = m.new_nis, updated_at = now()
from _yg_student_nis_renumber_map m
where r.student_id = m.student_id;

update public.app_docs d
set id = m.new_nis
from _yg_student_nis_renumber_map m
where d.collection = 'students' and d.id = m.temporary_nis;

update public.app_docs d
set
  id = (d.data->>'date') || '_' || m.new_nis,
  data = jsonb_set(d.data, '{nis}', to_jsonb(m.new_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'attendance' and d.data->>'nis' = m.temporary_nis;

update public.app_docs d
set data = jsonb_set(d.data, '{nis}', to_jsonb(m.new_nis), true)
from _yg_student_nis_renumber_map m
where d.collection = 'grades' and d.data->>'nis' = m.temporary_nis;

update public.yg_discipline_scores t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

update public.yg_discipline_history t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

update public.yg_discipline_weekly_scores t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

update public.yg_student_notes t
set nis = m.new_nis
from _yg_student_nis_renumber_map m
where t.nis = m.temporary_nis;

-- Preserve both old and new labels in the private NIS history.
update private.yg_student_nis_history h
set retired_at = now()
from _yg_student_nis_renumber_map m
where h.student_id = m.student_id
  and h.nis = m.old_nis
  and h.retired_at is null;

insert into private.yg_student_nis_history(student_id, nis, reason)
select student_id, new_nis, 'Penomoran ulang berdasarkan Batch'
from _yg_student_nis_renumber_map;

-- The counter continues after the final assigned NIS; deleted NIS values
-- are never reused.
insert into private.yg_student_nis_counter(singleton_id, last_value)
select 1, count(*) from _yg_student_nis_renumber_map
on conflict (singleton_id) do update
set last_value = greatest(private.yg_student_nis_counter.last_value, excluded.last_value),
    updated_at = now();

-- Make all relational history tables refer to the immutable UUID as well.
alter table public.yg_discipline_scores
  alter column student_id set not null;
alter table public.yg_discipline_history
  alter column student_id set not null;
alter table public.yg_discipline_weekly_scores
  alter column student_id set not null;
alter table public.yg_student_notes
  alter column student_id set not null;

alter table public.yg_discipline_scores
  add constraint yg_discipline_scores_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;
alter table public.yg_discipline_history
  add constraint yg_discipline_history_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;
alter table public.yg_discipline_weekly_scores
  add constraint yg_discipline_weekly_scores_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;
alter table public.yg_student_notes
  add constraint yg_student_notes_student_id_fkey
  foreign key (student_id) references private.yg_student_registry(student_id) on delete restrict;

create index if not exists yg_discipline_scores_student_id_idx
  on public.yg_discipline_scores(student_id);
create index if not exists yg_discipline_history_student_id_idx
  on public.yg_discipline_history(student_id);
create index if not exists yg_discipline_weekly_scores_student_id_idx
  on public.yg_discipline_weekly_scores(student_id, week_start);
create index if not exists yg_student_notes_student_id_idx
  on public.yg_student_notes(student_id, created_at desc);

-- Keep the UUID binding in place for future student, attendance, and grade writes.
create or replace function private.yg_bind_app_docs_student_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_student_id uuid;
  v_deleted_at timestamptz;
  v_nis text;
begin
  if new.collection = 'students' then
    if tg_op = 'UPDATE'
       and old.collection = 'students'
       and old.id is distinct from new.id then
      raise exception 'NIS profil tidak dapat diubah langsung. Gunakan proses penomoran ulang yang menjaga identitas siswa.';
    end if;

    if new.id !~ '^YG[0-9]{4}$' then
      raise exception 'NIS tidak valid: gunakan format YG diikuti empat angka.';
    end if;

    select student_id, deleted_at
      into v_student_id, v_deleted_at
    from private.yg_student_registry
    where current_nis = new.id;

    if v_student_id is not null and v_deleted_at is not null then
      raise exception 'NIS ini sudah pernah dipakai dan tidak boleh digunakan kembali.';
    end if;

    if v_student_id is null then
      v_student_id := gen_random_uuid();
      insert into private.yg_student_registry(student_id, current_nis)
      values (v_student_id, new.id)
      on conflict (current_nis) do nothing;

      select student_id, deleted_at
        into v_student_id, v_deleted_at
      from private.yg_student_registry
      where current_nis = new.id;

      if v_deleted_at is not null then
        raise exception 'NIS ini sudah pernah dipakai dan tidak boleh digunakan kembali.';
      end if;

      insert into private.yg_student_nis_history(student_id, nis, reason)
      values (v_student_id, new.id, 'Siswa baru melalui aplikasi')
      on conflict (nis) where retired_at is null do nothing;

      insert into private.yg_student_nis_counter(singleton_id, last_value)
      values (1, substring(new.id from 3)::integer)
      on conflict (singleton_id) do update
        set last_value = greatest(private.yg_student_nis_counter.last_value, excluded.last_value),
            updated_at = now();
    end if;

    new.data := coalesce(new.data, '{}'::jsonb)
      || jsonb_build_object('student_id', v_student_id);
    return new;
  end if;

  if new.collection in ('attendance', 'grades') then
    v_nis := nullif(btrim(new.data->>'nis'), '');
    if v_nis is null then
      raise exception 'Riwayat absensi/nilai harus memiliki NIS siswa.';
    end if;

    select student_id into v_student_id
    from private.yg_student_registry
    where current_nis = v_nis and deleted_at is null;

    if v_student_id is null then
      raise exception 'NIS siswa tidak ditemukan atau sudah dinonaktifkan.';
    end if;

    new.data := coalesce(new.data, '{}'::jsonb)
      || jsonb_build_object('student_id', v_student_id);
  end if;

  return new;
end
$function$;

create trigger yg_bind_student_identity_app_docs
before insert or update of collection, id, data
on public.app_docs
for each row
when (new.collection in ('students', 'attendance', 'grades'))
execute function private.yg_bind_app_docs_student_identity();

-- Direct relational tables receive student_id from their current NIS.
create or replace function private.yg_bind_direct_student_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_student_id uuid;
begin
  select student_id into v_student_id
  from private.yg_student_registry
  where current_nis = new.nis and deleted_at is null;

  if v_student_id is null then
    raise exception 'NIS siswa tidak ditemukan atau sudah dinonaktifkan.';
  end if;

  new.student_id := v_student_id;
  return new;
end
$function$;

create trigger yg_bind_student_identity_discipline_scores
before insert or update of nis
on public.yg_discipline_scores
for each row execute function private.yg_bind_direct_student_identity();

create trigger yg_bind_student_identity_discipline_history
before insert or update of nis
on public.yg_discipline_history
for each row execute function private.yg_bind_direct_student_identity();

create trigger yg_bind_student_identity_discipline_weekly_scores
before insert or update of nis
on public.yg_discipline_weekly_scores
for each row execute function private.yg_bind_direct_student_identity();

create trigger yg_bind_student_identity_student_notes
before insert or update of nis
on public.yg_student_notes
for each row execute function private.yg_bind_direct_student_identity();

-- Retiring a profile marks the ID as historical and prevents NIS reuse.
create or replace function private.yg_retire_student_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_student_id uuid;
begin
  select student_id into v_student_id
  from private.yg_student_registry
  where current_nis = old.id;

  if v_student_id is not null then
    update private.yg_student_registry
    set deleted_at = now(), updated_at = now()
    where student_id = v_student_id and deleted_at is null;

    update private.yg_student_nis_history
    set retired_at = now()
    where student_id = v_student_id and nis = old.id and retired_at is null;
  end if;

  return old;
end
$function$;

create trigger yg_retire_student_identity_after_delete
after delete on public.app_docs
for each row
when (old.collection = 'students')
execute function private.yg_retire_student_identity();

-- New students receive the next NIS automatically. The RPC is the only
-- normal UI path for new profiles; authorization is checked server-side.
create or replace function public.yg_create_student_with_next_nis(p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth, pg_temp
as $function$
declare
  v_next integer;
  v_nis text;
  v_student_id uuid := gen_random_uuid();
  v_data jsonb;
begin
  if auth.uid() is null
     or not public.yg_is_active()
     or not public.yg_can_manage_students() then
    raise exception 'Tidak memiliki izin untuk menambahkan siswa.';
  end if;

  if jsonb_typeof(p_data) is distinct from 'object'
     or nullif(btrim(p_data->>'name'), '') is null then
    raise exception 'Nama siswa wajib diisi.';
  end if;

  insert into private.yg_student_nis_counter(singleton_id, last_value)
  values (1, 0)
  on conflict (singleton_id) do nothing;

  update private.yg_student_nis_counter
  set last_value = last_value + 1, updated_at = now()
  where singleton_id = 1 and last_value < 9999
  returning last_value into v_next;

  if v_next is null then
    raise exception 'Nomor NIS sudah mencapai batas YG9999.';
  end if;

  v_nis := 'YG' || lpad(v_next::text, 4, '0');
  v_data := (p_data - 'nis' - 'student_id')
    || jsonb_build_object('student_id', v_student_id);

  insert into private.yg_student_registry(student_id, current_nis)
  values (v_student_id, v_nis);

  insert into private.yg_student_nis_history(student_id, nis, reason)
  values (v_student_id, v_nis, 'Siswa baru melalui nomor otomatis');

  insert into public.app_docs(collection, id, data, updated_at)
  values ('students', v_nis, v_data, now());

  return jsonb_build_object('nis', v_nis, 'student_id', v_student_id);
end
$function$;

revoke all on function public.yg_create_student_with_next_nis(jsonb) from public, anon;
grant execute on function public.yg_create_student_with_next_nis(jsonb) to authenticated;

revoke all on function private.yg_bind_app_docs_student_identity() from public, anon, authenticated;
revoke all on function private.yg_bind_direct_student_identity() from public, anon, authenticated;
revoke all on function private.yg_retire_student_identity() from public, anon, authenticated;

comment on table private.yg_student_registry is
  'Identitas permanen siswa; current_nis adalah nomor yang sedang ditampilkan.';
comment on table private.yg_student_nis_history is
  'Riwayat seluruh NIS yang pernah dipasangkan dengan student_id.';
comment on function public.yg_create_student_with_next_nis(jsonb) is
  'Membuat profil siswa dengan NIS otomatis yang berurutan dan student_id permanen.';

-- Batch imports use one transaction so an invalid row cannot leave a partial import.
create or replace function public.yg_create_students_with_next_nis(p_students jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth, pg_temp
as $function$
declare
  v_item jsonb;
  v_created jsonb;
  v_results jsonb := '[]'::jsonb;
begin
  if auth.uid() is null
     or not public.yg_is_active()
     or not public.yg_can_manage_students() then
    raise exception 'Tidak memiliki izin untuk menambahkan siswa.';
  end if;

  if jsonb_typeof(p_students) is distinct from 'array' then
    raise exception 'Daftar import harus berupa array.';
  end if;
  if jsonb_array_length(p_students) < 1 or jsonb_array_length(p_students) > 500 then
    raise exception 'Daftar import harus berisi 1 sampai 500 siswa.';
  end if;

  for v_item in
    select value from jsonb_array_elements(p_students) as rows(value)
  loop
    v_created := public.yg_create_student_with_next_nis(v_item);
    v_results := v_results || jsonb_build_array(v_created);
  end loop;

  return v_results;
end
$function$;

revoke all on function public.yg_create_students_with_next_nis(jsonb) from public, anon;
grant execute on function public.yg_create_students_with_next_nis(jsonb) to authenticated;

comment on function public.yg_create_students_with_next_nis(jsonb) is
  'Import siswa secara atomik dengan NIS otomatis dan student_id permanen.';
