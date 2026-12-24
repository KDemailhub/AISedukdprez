
-- 1) media_items video metadata
ALTER TABLE public.media_items
  ADD COLUMN IF NOT EXISTS duration_seconds numeric,
  ADD COLUMN IF NOT EXISTS width integer,
  ADD COLUMN IF NOT EXISTS height integer,
  ADD COLUMN IF NOT EXISTS poster_url text;

-- 2) course_canvases
CREATE TABLE IF NOT EXISTS public.course_canvases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE UNIQUE,
  admin_name text,
  background_url text,
  background_color text DEFAULT '#0a0a0a',
  width integer NOT NULL DEFAULT 8000,
  height integer NOT NULL DEFAULT 5000,
  default_transition_ms integer NOT NULL DEFAULT 1200,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.course_canvases TO authenticated;
GRANT ALL ON public.course_canvases TO service_role;

ALTER TABLE public.course_canvases ENABLE ROW LEVEL SECURITY;

CREATE POLICY "canvas_select" ON public.course_canvases FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), admin_name));
CREATE POLICY "canvas_insert" ON public.course_canvases FOR INSERT TO authenticated
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name));
CREATE POLICY "canvas_update" ON public.course_canvases FOR UPDATE TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name))
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name));
CREATE POLICY "canvas_delete" ON public.course_canvases FOR DELETE TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name));

CREATE TRIGGER course_canvases_updated_at
  BEFORE UPDATE ON public.course_canvases
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 3) topic_frames
CREATE TABLE IF NOT EXISTS public.topic_frames (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE UNIQUE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  admin_name text,
  x numeric NOT NULL DEFAULT 0,
  y numeric NOT NULL DEFAULT 0,
  zoom numeric NOT NULL DEFAULT 1,
  rotation numeric NOT NULL DEFAULT 0,
  order_index integer NOT NULL DEFAULT 0,
  enter_transition text NOT NULL DEFAULT 'zoom',
  hold_ms integer NOT NULL DEFAULT 0,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS topic_frames_course_idx ON public.topic_frames(course_id, order_index);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.topic_frames TO authenticated;
GRANT ALL ON public.topic_frames TO service_role;

ALTER TABLE public.topic_frames ENABLE ROW LEVEL SECURITY;

CREATE POLICY "frames_select" ON public.topic_frames FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), admin_name));
CREATE POLICY "frames_insert" ON public.topic_frames FOR INSERT TO authenticated
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name));
CREATE POLICY "frames_update" ON public.topic_frames FOR UPDATE TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name))
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name));
CREATE POLICY "frames_delete" ON public.topic_frames FOR DELETE TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name));

CREATE TRIGGER topic_frames_updated_at
  BEFORE UPDATE ON public.topic_frames
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 4) podcast_timeline_events
CREATE TABLE IF NOT EXISTS public.podcast_timeline_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  admin_name text,
  kind text NOT NULL,
  start_ms numeric NOT NULL DEFAULT 0,
  end_ms numeric NOT NULL DEFAULT 0,
  sentence_id text,
  sentence_char_start integer,
  sentence_char_end integer,
  media_id uuid REFERENCES public.media_items(id) ON DELETE SET NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  z_index integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS podcast_events_topic_idx ON public.podcast_timeline_events(topic_id, start_ms);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.podcast_timeline_events TO authenticated;
GRANT ALL ON public.podcast_timeline_events TO service_role;

ALTER TABLE public.podcast_timeline_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "podevents_select" ON public.podcast_timeline_events FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), admin_name));
CREATE POLICY "podevents_insert" ON public.podcast_timeline_events FOR INSERT TO authenticated
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name));
CREATE POLICY "podevents_update" ON public.podcast_timeline_events FOR UPDATE TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name))
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name));
CREATE POLICY "podevents_delete" ON public.podcast_timeline_events FOR DELETE TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name));

CREATE TRIGGER podcast_timeline_events_updated_at
  BEFORE UPDATE ON public.podcast_timeline_events
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
