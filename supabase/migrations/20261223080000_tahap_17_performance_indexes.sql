-- Revisi Tahap 17: indexes for frequently used sort and foreign-key paths.
-- This migration is intentionally committed to the revision branch only.
-- Apply through the normal Supabase migration process after Preview validation.

-- The audit view reads the newest 100 records ordered by JSON timestamp.
CREATE INDEX IF NOT EXISTS app_docs_audit_at_id_idx
  ON public.app_docs ((data ->> 'at') DESC, id DESC)
  WHERE collection = 'audit';

-- Foreign-key indexes reported by the Supabase performance advisor.
CREATE INDEX IF NOT EXISTS survey_answers_question_id_idx
  ON public.survey_answers (question_id);

CREATE INDEX IF NOT EXISTS survey_periods_created_by_idx
  ON public.survey_periods (created_by);

CREATE INDEX IF NOT EXISTS survey_questions_created_by_idx
  ON public.survey_questions (created_by);

CREATE INDEX IF NOT EXISTS survey_questions_updated_by_idx
  ON public.survey_questions (updated_by);

CREATE INDEX IF NOT EXISTS yg_chat_conversations_created_by_idx
  ON public.yg_chat_conversations (created_by);

CREATE INDEX IF NOT EXISTS yg_chat_message_hides_user_id_idx
  ON public.yg_chat_message_hides (user_id);

CREATE INDEX IF NOT EXISTS yg_chat_messages_deleted_by_idx
  ON public.yg_chat_messages (deleted_by);

CREATE INDEX IF NOT EXISTS yg_chat_messages_sender_id_idx
  ON public.yg_chat_messages (sender_id);

CREATE INDEX IF NOT EXISTS yg_report_recipients_created_by_idx
  ON public.yg_report_recipients (created_by);

CREATE INDEX IF NOT EXISTS yg_report_recipients_updated_by_idx
  ON public.yg_report_recipients (updated_by);

CREATE INDEX IF NOT EXISTS yg_report_settings_updated_by_idx
  ON public.yg_report_settings (updated_by);

CREATE INDEX IF NOT EXISTS yg_student_notes_created_by_idx
  ON public.yg_student_notes (created_by);

CREATE INDEX IF NOT EXISTS yg_student_notes_updated_by_idx
  ON public.yg_student_notes (updated_by);
