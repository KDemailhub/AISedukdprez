ALTER TABLE public.topic_frames
  ADD COLUMN IF NOT EXISTS background_color text,
  ADD COLUMN IF NOT EXISTS opacity numeric NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS transparent_card boolean NOT NULL DEFAULT false;

ALTER TABLE public.course_canvases
  ADD COLUMN IF NOT EXISTS default_frame_bg text,
  ADD COLUMN IF NOT EXISTS default_frame_opacity numeric NOT NULL DEFAULT 1;