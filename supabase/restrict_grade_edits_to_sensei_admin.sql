create or replace function public.yg_can_edit_student_scores()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.app_users u
    where u.id = auth.uid()
      and u.active is true
      and (u.is_master is true or u.role = 'sensei')
  );
$function$;

revoke all on function public.yg_can_edit_student_scores() from public;
grant execute on function public.yg_can_edit_student_scores() to authenticated;

drop policy if exists "active users insert shared docs" on public.app_docs;
create policy "active users insert shared docs"
on public.app_docs
for insert
to authenticated
with check (
  public.yg_is_active()
  and (
    (
      not public.yg_is_pengawas()
      and collection = any (array['attendance', 'presence', 'audit']::text[])
    )
    or (
      collection = 'grades'
      and public.yg_can_edit_student_scores()
    )
    or (
      public.yg_is_pengawas()
      and collection = 'presence'
    )
    or (
      collection = any (array['students', 'classes', 'batches']::text[])
      and public.yg_can_manage_students()
    )
    or (
      collection = 'calendar'
      and not public.yg_is_pengawas()
    )
  )
);

drop policy if exists "active users update shared docs" on public.app_docs;
create policy "active users update shared docs"
on public.app_docs
for update
to authenticated
using (
  public.yg_is_active()
  and (
    (
      not public.yg_is_pengawas()
      and collection = any (array['attendance', 'presence']::text[])
    )
    or (
      collection = 'grades'
      and public.yg_can_edit_student_scores()
    )
    or (
      public.yg_is_pengawas()
      and collection = 'presence'
    )
    or (
      collection = any (array['students', 'classes', 'batches']::text[])
      and public.yg_can_manage_students()
    )
    or (
      collection = 'calendar'
      and not public.yg_is_pengawas()
    )
  )
)
with check (
  public.yg_is_active()
  and (
    (
      not public.yg_is_pengawas()
      and collection = any (array['attendance', 'presence']::text[])
    )
    or (
      collection = 'grades'
      and public.yg_can_edit_student_scores()
    )
    or (
      public.yg_is_pengawas()
      and collection = 'presence'
    )
    or (
      collection = any (array['students', 'classes', 'batches']::text[])
      and public.yg_can_manage_students()
    )
    or (
      collection = 'calendar'
      and not public.yg_is_pengawas()
    )
  )
);

drop policy if exists "active users delete shared docs" on public.app_docs;
create policy "active users delete shared docs"
on public.app_docs
for delete
to authenticated
using (
  public.yg_is_active()
  and (
    (
      not public.yg_is_pengawas()
      and collection = any (array['attendance', 'presence']::text[])
    )
    or (
      collection = 'grades'
      and public.yg_can_edit_student_scores()
    )
    or (
      public.yg_is_pengawas()
      and collection = 'presence'
    )
    or (
      collection = any (array['students', 'classes']::text[])
      and public.yg_can_manage_students()
    )
    or (
      collection = 'batches'
      and public.yg_is_admin()
    )
    or (
      collection = 'calendar'
      and not public.yg_is_pengawas()
    )
  )
);
