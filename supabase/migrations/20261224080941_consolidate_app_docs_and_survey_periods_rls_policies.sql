BEGIN;

-- Consolidate audit + shared-document INSERT so authenticated users evaluate one policy.
DROP POLICY IF EXISTS "active users can insert audit logs" ON public.app_docs;
DROP POLICY IF EXISTS "active users insert shared docs" ON public.app_docs;
CREATE POLICY "active users insert shared docs"
ON public.app_docs
FOR INSERT
TO authenticated
WITH CHECK (
  yg_is_active()
  AND (
    collection = 'audit'::text
    OR ((NOT yg_is_pengawas()) AND collection = ANY (ARRAY['attendance'::text, 'presence'::text]))
    OR (collection = 'grades'::text AND yg_can_edit_student_scores())
    OR (yg_is_pengawas() AND collection = 'presence'::text)
    OR (collection = ANY (ARRAY['students'::text, 'classes'::text, 'batches'::text]) AND yg_can_manage_students())
    OR (collection = 'calendar'::text AND NOT yg_is_pengawas())
  )
);

-- Replace the FOR ALL Admin policy with command-specific policies.
-- Admin SELECT remains in the single manager_read policy alongside Pengawas.
DROP POLICY IF EXISTS "survey_periods_admin_manage" ON public.survey_periods;
DROP POLICY IF EXISTS "survey_periods_manager_read" ON public.survey_periods;

CREATE POLICY "survey_periods_manager_read"
ON public.survey_periods
FOR SELECT
TO authenticated
USING (yg_is_active() AND (yg_is_admin() OR yg_is_pengawas()));

CREATE POLICY "survey_periods_admin_insert"
ON public.survey_periods
FOR INSERT
TO authenticated
WITH CHECK (yg_is_active() AND yg_is_admin());

CREATE POLICY "survey_periods_admin_update"
ON public.survey_periods
FOR UPDATE
TO authenticated
USING (yg_is_active() AND yg_is_admin())
WITH CHECK (yg_is_active() AND yg_is_admin());

CREATE POLICY "survey_periods_admin_delete"
ON public.survey_periods
FOR DELETE
TO authenticated
USING (yg_is_active() AND yg_is_admin());

COMMIT;
