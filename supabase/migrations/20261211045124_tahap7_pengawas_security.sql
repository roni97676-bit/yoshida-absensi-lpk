-- Revisi Tahap 7 — 11 Desember 2026
-- Role Pengawas, perlindungan Master Admin, RLS app_docs, dan privilege/index.
-- Migration diterapkan pada proyek Supabase Yoshida Gakkou.

ALTER TABLE public.app_users DROP CONSTRAINT IF EXISTS app_users_role_check;
ALTER TABLE public.app_users
  ADD CONSTRAINT app_users_role_check
  CHECK (role IN ('admin', 'pengawas', 'sensei', 'tester'));

UPDATE public.app_users
SET role = 'pengawas',
    perms = jsonb_build_object('rekap', true, 'export', true, 'edit', false, 'siswa', false),
    updated_at = now()
WHERE role = 'admin'
  AND is_master IS NOT TRUE;

ALTER TABLE public.app_users
  ADD CONSTRAINT app_users_admin_master_only_check
  CHECK ((role <> 'admin' OR is_master IS TRUE)
     AND (is_master IS NOT TRUE OR role = 'admin'));

CREATE UNIQUE INDEX IF NOT EXISTS app_users_single_master_uidx
  ON public.app_users ((is_master))
  WHERE is_master IS TRUE;

CREATE OR REPLACE FUNCTION public.yg_protect_master_account()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF OLD.is_master IS TRUE
     AND (
       NEW.is_master IS DISTINCT FROM TRUE
       OR NEW.role IS DISTINCT FROM 'admin'
       OR NEW.active IS DISTINCT FROM TRUE
     ) THEN
    RAISE EXCEPTION 'Akun Master Admin tidak boleh diturunkan peran atau dinonaktifkan.'
      USING errcode = '42501';
  END IF;

  IF NEW.is_master IS TRUE AND NEW.role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Role akun Master Admin harus tetap admin.'
      USING errcode = '23514';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS yg_protect_master_account ON public.app_users;
CREATE TRIGGER yg_protect_master_account
BEFORE UPDATE OF role, active, is_master ON public.app_users
FOR EACH ROW EXECUTE FUNCTION public.yg_protect_master_account();

CREATE OR REPLACE FUNCTION public.yg_prevent_master_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF OLD.is_master IS TRUE THEN
    RAISE EXCEPTION 'Akun Master Admin tidak boleh dihapus.'
      USING errcode = '42501';
  END IF;
  RETURN OLD;
END;
$function$;

DROP TRIGGER IF EXISTS yg_prevent_master_delete ON public.app_users;
CREATE TRIGGER yg_prevent_master_delete
BEFORE DELETE ON public.app_users
FOR EACH ROW EXECUTE FUNCTION public.yg_prevent_master_delete();

CREATE OR REPLACE FUNCTION public.yg_is_pengawas()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.app_users u
    WHERE u.id = (SELECT auth.uid())
      AND u.active IS TRUE
      AND u.role = 'pengawas'
  );
$function$;

REVOKE ALL ON FUNCTION public.yg_is_pengawas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.yg_is_pengawas() TO authenticated;

DROP POLICY IF EXISTS "active users read app docs" ON public.app_docs;
DROP POLICY IF EXISTS "active users insert shared docs" ON public.app_docs;
DROP POLICY IF EXISTS "active users update shared docs" ON public.app_docs;
DROP POLICY IF EXISTS "active users delete shared docs" ON public.app_docs;
DROP POLICY IF EXISTS "authorized users insert master data" ON public.app_docs;
DROP POLICY IF EXISTS "authorized users update master data" ON public.app_docs;
DROP POLICY IF EXISTS "yg_calendar_insert_active" ON public.app_docs;
DROP POLICY IF EXISTS "yg_calendar_update_active" ON public.app_docs;
DROP POLICY IF EXISTS "yg_calendar_delete_active" ON public.app_docs;

CREATE POLICY "active users read app docs"
ON public.app_docs
FOR SELECT TO authenticated
USING (
  public.yg_is_active()
  AND (
    NOT public.yg_is_pengawas()
    OR collection = ANY (ARRAY[
      'attendance'::text, 'grades'::text, 'students'::text,
      'classes'::text, 'batches'::text, 'calendar'::text, 'presence'::text
    ])
  )
);

CREATE POLICY "active users insert shared docs"
ON public.app_docs
FOR INSERT TO authenticated
WITH CHECK (
  public.yg_is_active()
  AND (
    (NOT public.yg_is_pengawas()
      AND collection = ANY (ARRAY['attendance'::text, 'presence'::text, 'audit'::text, 'grades'::text]))
    OR (public.yg_is_pengawas() AND collection = 'presence'::text)
    OR (collection = ANY (ARRAY['students'::text, 'classes'::text, 'batches'::text])
        AND public.yg_can_manage_students())
    OR (collection = 'calendar'::text AND NOT public.yg_is_pengawas())
  )
);

CREATE POLICY "active users update shared docs"
ON public.app_docs
FOR UPDATE TO authenticated
USING (
  public.yg_is_active()
  AND (
    (NOT public.yg_is_pengawas()
      AND collection = ANY (ARRAY['attendance'::text, 'presence'::text, 'grades'::text]))
    OR (public.yg_is_pengawas() AND collection = 'presence'::text)
    OR (collection = ANY (ARRAY['students'::text, 'classes'::text, 'batches'::text])
        AND public.yg_can_manage_students())
    OR (collection = 'calendar'::text AND NOT public.yg_is_pengawas())
  )
)
WITH CHECK (
  public.yg_is_active()
  AND (
    (NOT public.yg_is_pengawas()
      AND collection = ANY (ARRAY['attendance'::text, 'presence'::text, 'grades'::text]))
    OR (public.yg_is_pengawas() AND collection = 'presence'::text)
    OR (collection = ANY (ARRAY['students'::text, 'classes'::text, 'batches'::text])
        AND public.yg_can_manage_students())
    OR (collection = 'calendar'::text AND NOT public.yg_is_pengawas())
  )
);

CREATE POLICY "active users delete shared docs"
ON public.app_docs
FOR DELETE TO authenticated
USING (
  public.yg_is_active()
  AND (
    (NOT public.yg_is_pengawas()
      AND collection = ANY (ARRAY['attendance'::text, 'presence'::text, 'grades'::text]))
    OR (public.yg_is_pengawas() AND collection = 'presence'::text)
    OR (collection = ANY (ARRAY['students'::text, 'classes'::text])
        AND public.yg_can_manage_students())
    OR (collection = 'batches'::text AND public.yg_is_admin())
    OR (collection = 'calendar'::text AND NOT public.yg_is_pengawas())
  )
);

DROP POLICY IF EXISTS "users can read own profile and admins can read directory" ON public.app_users;
CREATE POLICY "users can read own profile and admins can read directory"
ON public.app_users
FOR SELECT TO authenticated
USING (
  (id = (SELECT auth.uid()))
  OR (SELECT public.yg_is_admin())
);

REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.yg_protect_master_flag() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.yg_protect_master_account() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.yg_prevent_master_delete() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.yg_is_active() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.yg_is_active() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.yg_is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.yg_is_admin() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.yg_can_manage_students() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.yg_can_manage_students() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.yg_delete_students_with_history(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.yg_delete_students_with_history(text[]) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.yg_set_discipline_score(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.yg_set_discipline_score(text, integer) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.yg_set_discipline_score(text, integer, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.yg_set_discipline_score(text, integer, date) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.yg_discipline_can_access_student(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.yg_discipline_is_master() FROM PUBLIC, anon, authenticated;

REVOKE TRUNCATE, TRIGGER, REFERENCES
ON TABLE public.yg_discipline_weekly_scores
FROM anon, authenticated;

CREATE INDEX IF NOT EXISTS yg_discipline_history_changed_by_idx
  ON public.yg_discipline_history (changed_by);
CREATE INDEX IF NOT EXISTS yg_discipline_scores_updated_by_idx
  ON public.yg_discipline_scores (updated_by);
CREATE INDEX IF NOT EXISTS yg_discipline_weekly_scores_updated_by_idx
  ON public.yg_discipline_weekly_scores (updated_by);
