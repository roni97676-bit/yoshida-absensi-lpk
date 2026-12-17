-- Database policy applied to Supabase migration:
-- 20261217071637_allow_active_users_audit_insert
-- Allow active authenticated users (including Pengawas) to append audit
-- records only. This does not grant read/update/delete access to audit rows.
create policy "active users can insert audit logs"
on public.app_docs
for insert
to authenticated
with check (
  yg_is_active()
  and collection = 'audit'
);
