-- Survey hardening: opaque student access tokens, atomic submission, safe question reordering.
-- Review and apply only to an isolated Preview database. This file is NOT auto-executed.

create table if not exists public.survey_student_tokens (
  student_nis text primary key,
  token_hash text not null unique,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revoked_at timestamptz
);


create table if not exists public.survey_access_rate_limits (
  key_hash text not null,
  window_start timestamptz not null,
  hit_count integer not null default 1 check (hit_count > 0),
  primary key (key_hash, window_start)
);
alter table public.survey_access_rate_limits enable row level security;
revoke all on public.survey_access_rate_limits from anon, authenticated;
grant all on public.survey_access_rate_limits to service_role;

create or replace function public.yg_survey_allow_request(p_key_hash text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $rate$
declare
  v_window timestamptz := date_bin('15 minutes', now(), timestamptz '2000-01-01');
  v_hits integer;
begin
  if p_key_hash is null or length(p_key_hash) <> 64 then return false; end if;
  delete from public.survey_access_rate_limits
  where window_start < now() - interval '1 day';
  insert into public.survey_access_rate_limits(key_hash, window_start, hit_count)
  values (p_key_hash, v_window, 1)
  on conflict (key_hash, window_start)
  do update set hit_count = public.survey_access_rate_limits.hit_count + 1
  returning hit_count into v_hits;
  return v_hits <= 30;
end;
$rate$;
revoke all on function public.yg_survey_allow_request(text) from public, anon, authenticated;
grant execute on function public.yg_survey_allow_request(text) to service_role;

alter table public.survey_student_tokens enable row level security;
revoke all on public.survey_student_tokens from anon, authenticated;
grant all on public.survey_student_tokens to service_role;

create or replace function public.yg_survey_reorder_questions(
  p_period_id uuid,
  p_question_ids uuid[],
  p_updated_by uuid
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
  v_count integer;
  v_max integer;
begin
  select status into v_status
  from public.survey_periods
  where id = p_period_id
  for update;

  if not found then raise exception 'PERIOD_NOT_FOUND'; end if;
  if v_status = 'closed' then raise exception 'PERIOD_CLOSED'; end if;
  if p_question_ids is null then raise exception 'INVALID_ORDER'; end if;

  select count(*), coalesce(max(position), 0)
  into v_count, v_max
  from public.survey_questions
  where period_id = p_period_id;

  if cardinality(p_question_ids) <> v_count
     or cardinality(p_question_ids) <> (
       select count(distinct x) from unnest(p_question_ids) as t(x)
     )
     or exists (
       select 1
       from unnest(p_question_ids) as t(x)
       left join public.survey_questions q
         on q.id = t.x and q.period_id = p_period_id
       where q.id is null
     ) then
    raise exception 'INVALID_ORDER';
  end if;

  -- Move all rows to a collision-free positive range before assigning 1..N.
  update public.survey_questions q
  set position = v_max + ranked.ordinality,
      updated_by = p_updated_by,
      updated_at = now()
  from unnest(p_question_ids) with ordinality as ranked(id, ordinality)
  where q.id = ranked.id and q.period_id = p_period_id;

  update public.survey_questions q
  set position = ranked.ordinality,
      updated_at = now()
  from unnest(p_question_ids) with ordinality as ranked(id, ordinality)
  where q.id = ranked.id and q.period_id = p_period_id;
end;
$$;

create or replace function public.yg_survey_submit_response(
  p_period_id uuid,
  p_student_nis text,
  p_student_name_snapshot text,
  p_class_id text,
  p_class_name_snapshot text,
  p_sensei_id text,
  p_sensei_name_snapshot text,
  p_comment text,
  p_answers jsonb
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_period public.survey_periods%rowtype;
  v_response_id uuid;
  v_active_count integer;
begin
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'INVALID_ANSWERS';
  end if;

  select * into v_period
  from public.survey_periods
  where id = p_period_id
  for share;

  if not found or v_period.status <> 'open'
     or (now() at time zone 'Asia/Jakarta')::date < v_period.starts_on
     or (now() at time zone 'Asia/Jakarta')::date > v_period.ends_on then
    raise exception 'PERIOD_NOT_AVAILABLE';
  end if;

  select count(*) into v_active_count
  from public.survey_questions
  where period_id = p_period_id and is_active = true;

  if v_active_count = 0 then raise exception 'NO_ACTIVE_QUESTIONS'; end if;

  if exists (
    select 1
    from public.survey_questions q
    where q.period_id = p_period_id
      and q.is_active = true
      and q.is_required = true
      and not (p_answers ? q.id::text)
  ) then
    raise exception 'REQUIRED_ANSWER_MISSING';
  end if;

  if exists (
    select 1
    from jsonb_each(p_answers) a
    left join public.survey_questions q
      on q.id::text = a.key
     and q.period_id = p_period_id
     and q.is_active = true
    where q.id is null
       or jsonb_typeof(a.value) <> 'number'
       or (a.value #>> '{}') !~ '^[1-5]$'
  ) then
    raise exception 'INVALID_ANSWER_VALUE';
  end if;

  insert into public.survey_responses (
    period_id, student_nis, student_name_snapshot, class_id,
    class_name_snapshot, sensei_id, sensei_name_snapshot, comment
  ) values (
    p_period_id, p_student_nis, p_student_name_snapshot, p_class_id,
    p_class_name_snapshot, p_sensei_id, p_sensei_name_snapshot,
    nullif(left(trim(coalesce(p_comment, '')), 2000), '')
  ) returning id into v_response_id;

  insert into public.survey_answers (
    response_id, question_id, question_text_snapshot, score
  )
  select
    v_response_id, q.id, q.question_text, (a.value #>> '{}')::smallint
  from jsonb_each(p_answers) a
  join public.survey_questions q
    on q.id::text = a.key
   and q.period_id = p_period_id
   and q.is_active = true;

  return v_response_id;
end;
$$;

revoke all on function public.yg_survey_reorder_questions(uuid, uuid[], uuid) from public, anon, authenticated;
grant execute on function public.yg_survey_reorder_questions(uuid, uuid[], uuid) to service_role;
revoke all on function public.yg_survey_submit_response(uuid, text, text, text, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.yg_survey_submit_response(uuid, text, text, text, text, text, text, text, jsonb) to service_role;
