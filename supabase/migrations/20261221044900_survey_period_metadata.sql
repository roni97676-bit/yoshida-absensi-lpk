-- Let an angket draft exist before its schedule is known.
ALTER TABLE public.survey_periods
  ADD COLUMN IF NOT EXISTS notes text;

ALTER TABLE public.survey_periods
  ALTER COLUMN starts_on DROP NOT NULL,
  ALTER COLUMN ends_on DROP NOT NULL;
