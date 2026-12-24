ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS slide_format text NOT NULL DEFAULT 'comfortable';

ALTER TABLE public.courses
  DROP CONSTRAINT IF EXISTS courses_slide_format_check;

ALTER TABLE public.courses
  ADD CONSTRAINT courses_slide_format_check
  CHECK (slide_format IN ('comfortable', 'balanced', 'dense'));