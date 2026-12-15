create schema if not exists private;
grant usage on schema private to authenticated;

create or replace function private.yg_can_access_student_note(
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

revoke all on function private.yg_can_access_student_note(text, boolean) from public;
revoke all on function private.yg_can_access_student_note(text, boolean) from anon;
grant execute on function private.yg_can_access_student_note(text, boolean) to authenticated;

drop policy if exists "active profile readers can read student notes" on public.yg_student_notes;
drop policy if exists "master and assigned sensei can add student notes" on public.yg_student_notes;
drop policy if exists "master and assigned sensei can edit student notes" on public.yg_student_notes;

create policy "active profile readers can read student notes"
on public.yg_student_notes for select to authenticated
using ((select private.yg_can_access_student_note(nis, false)));

create policy "master and assigned sensei can add student notes"
on public.yg_student_notes for insert to authenticated
with check (
  created_by = (select auth.uid())
  and (select private.yg_can_access_student_note(nis, true))
);

create policy "master and assigned sensei can edit student notes"
on public.yg_student_notes for update to authenticated
using ((select private.yg_can_access_student_note(nis, true)))
with check (
  (select private.yg_can_access_student_note(nis, true))
  and updated_by = (select auth.uid())
);

drop function public.yg_can_access_student_note(text, boolean);
