ALTER TABLE public.course_canvases
  ADD COLUMN IF NOT EXISTS editor_pan_x numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS editor_pan_y numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS editor_zoom numeric NOT NULL DEFAULT 0.2,
  ADD COLUMN IF NOT EXISTS editor_rotation numeric NOT NULL DEFAULT 0;