ALTER TABLE public.survey_periods DROP CONSTRAINT IF EXISTS survey_periods_status_check;
ALTER TABLE public.survey_periods ADD CONSTRAINT survey_periods_status_check CHECK (status = ANY (ARRAY['draft'::text, 'open'::text, 'finished'::text, 'closed'::text]));
