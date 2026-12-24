BEGIN;

-- Remove duplicated INSERT allowance: audit remains covered by its dedicated policy.
DROP POLICY IF EXISTS "active users insert shared docs" ON public.app_docs;
CREATE POLICY "active users insert shared docs"
ON public.app_docs
FOR INSERT
TO authenticated
WITH CHECK (
  yg_is_active()
  AND (
    ((NOT yg_is_pengawas()) AND collection = ANY (ARRAY['attendance'::text, 'presence'::text]))
    OR (collection = 'grades'::text AND yg_can_edit_student_scores())
    OR (yg_is_pengawas() AND collection = 'presence'::text)
    OR (collection = ANY (ARRAY['students'::text, 'classes'::text, 'batches'::text]) AND yg_can_manage_students())
    OR (collection = 'calendar'::text AND NOT yg_is_pengawas())
  )
);

-- Admin SELECT access is already provided by survey_periods_admin_manage (FOR ALL).
-- This policy therefore only needs to cover active Pengawas users.
DROP POLICY IF EXISTS "survey_periods_manager_read" ON public.survey_periods;
CREATE POLICY "survey_periods_manager_read"
ON public.survey_periods
FOR SELECT
TO authenticated
USING (yg_is_active() AND yg_is_pengawas());

-- Enable Postgres Changes for weekly discipline scores without changing table grants or RLS.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'yg_discipline_weekly_scores'
  ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.yg_discipline_weekly_scores';
  END IF;
END
$$;

COMMIT;
