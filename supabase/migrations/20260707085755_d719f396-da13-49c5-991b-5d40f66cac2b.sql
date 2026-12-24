
-- 1) Sub-frames for Prezi-style nested cinematic zoom
CREATE TABLE public.topic_subframes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  admin_name text,
  x double precision NOT NULL DEFAULT 0,
  y double precision NOT NULL DEFAULT 0,
  zoom double precision NOT NULL DEFAULT 1,
  rotation double precision NOT NULL DEFAULT 0,
  label text,
  order_index integer NOT NULL DEFAULT 0,
  hold_ms integer NOT NULL DEFAULT 0,
  enter_transition text NOT NULL DEFAULT 'zoom',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX topic_subframes_topic_idx ON public.topic_subframes(topic_id, order_index);
CREATE INDEX topic_subframes_course_idx ON public.topic_subframes(course_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.topic_subframes TO authenticated;
GRANT ALL ON public.topic_subframes TO service_role;

ALTER TABLE public.topic_subframes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "subframes_select" ON public.topic_subframes FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), admin_name));
CREATE POLICY "subframes_insert" ON public.topic_subframes FOR INSERT TO authenticated
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name));
CREATE POLICY "subframes_update" ON public.topic_subframes FOR UPDATE TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name))
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name));
CREATE POLICY "subframes_delete" ON public.topic_subframes FOR DELETE TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name));

CREATE TRIGGER topic_subframes_updated_at
  BEFORE UPDATE ON public.topic_subframes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2) Remove podcast timeline/annotate feature entirely
DROP TABLE IF EXISTS public.podcast_timeline_events CASCADE;
