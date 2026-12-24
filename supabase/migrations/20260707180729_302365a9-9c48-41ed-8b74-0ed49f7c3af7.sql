ALTER TABLE public.watermark_settings 
ADD COLUMN IF NOT EXISTS mark_count int NOT NULL DEFAULT 1 CHECK (mark_count BETWEEN 1 AND 2);