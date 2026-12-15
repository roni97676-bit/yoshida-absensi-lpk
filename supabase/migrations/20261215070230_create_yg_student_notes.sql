create table public.yg_student_notes (
  id uuid primary key default gen_random_uuid(),
  nis text not null,
  note text not null,
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_by_name text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  updated_by_name text,
  constraint yg_student_notes_note_length
    check (char_length(btrim(note)) between 1 and 2000)
);

create index yg_student_notes_nis_created_at_idx
  on public.yg_student_notes (nis, created_at desc);

alter table public.yg_student_notes enable row level security;

create or replace function public.yg_can_access_student_note(
  p_nis text,
  p_allow_write boolean default false
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.app_users u
    join public.app_docs st
      on st.collection = 'students'
     and st.id = p_nis
    left join public.app_docs c
      on c.collection = 'classes'
     and c.id = st.data ->> 'classId'
    where u.id = (select auth.uid())
      and u.active is true
      and (
        u.is_master is true
        or (
          p_allow_write is false
          and u.role = 'pengawas'
        )
        or (
          u.role = 'sensei'
          and exists (
            select 1
            from jsonb_array_elements_text(
              case
                when jsonb_typeof(c.data -> 'senseiIds') = 'array'
                  then c.data -> 'senseiIds'
                else '[]'::jsonb
              end
            ) as assigned(sensei_ref)
            where lower(btrim(assigned.sensei_ref)) in (
              lower(btrim(u.id::text)),
              lower(btrim(u.email))
            )
          )
        )
      )
  );
$function$;

revoke all on function public.yg_can_access_student_note(text, boolean) from public;
revoke all on function public.yg_can_access_student_note(text, boolean) from anon;
grant execute on function public.yg_can_access_student_note(text, boolean) to authenticated;

revoke all on public.yg_student_notes from anon, public, authenticated;
grant select on public.yg_student_notes to authenticated;
grant insert (nis, note, created_by_name) on public.yg_student_notes to authenticated;
grant update (note, updated_at, updated_by, updated_by_name) on public.yg_student_notes to authenticated;

create policy "active profile readers can read student notes"
on public.yg_student_notes
for select
to authenticated
using ((select public.yg_can_access_student_note(nis, false)));

create policy "master and assigned sensei can add student notes"
on public.yg_student_notes
for insert
to authenticated
with check (
  created_by = (select auth.uid())
  and (select public.yg_can_access_student_note(nis, true))
);

create policy "master and assigned sensei can edit student notes"
on public.yg_student_notes
for update
to authenticated
using ((select public.yg_can_access_student_note(nis, true)))
with check (
  (select public.yg_can_access_student_note(nis, true))
  and updated_by = (select auth.uid())
);
