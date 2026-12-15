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
    where u.id = (select auth.uid())
      and u.active is true
      and (
        u.is_master is true
        or u.role = 'sensei'
        or (
          p_allow_write is false
          and u.role = 'pengawas'
        )
      )
  );
$function$;
