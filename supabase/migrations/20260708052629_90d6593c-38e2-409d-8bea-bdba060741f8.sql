ALTER TABLE public.topic_frames    ADD COLUMN IF NOT EXISTS parent_frame_id    uuid REFERENCES public.topic_frames(id)    ON DELETE SET NULL;
ALTER TABLE public.topic_subframes ADD COLUMN IF NOT EXISTS parent_subframe_id uuid REFERENCES public.topic_subframes(id) ON DELETE SET NULL;
ALTER TABLE public.topics
  ADD COLUMN IF NOT EXISTS podcast_regular_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS podcast_canvas_enabled  boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS topic_frames_parent_idx    ON public.topic_frames(parent_frame_id);
CREATE INDEX IF NOT EXISTS topic_subframes_parent_idx ON public.topic_subframes(parent_subframe_id);