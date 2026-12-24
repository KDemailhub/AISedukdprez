
-- Add width/height to topic_frames
ALTER TABLE public.topic_frames
  ADD COLUMN IF NOT EXISTS width int NOT NULL DEFAULT 1600,
  ADD COLUMN IF NOT EXISTS height int NOT NULL DEFAULT 900;

-- Add width/height/rotation to topic_subframes (rotation already exists)
ALTER TABLE public.topic_subframes
  ADD COLUMN IF NOT EXISTS width int NOT NULL DEFAULT 1200,
  ADD COLUMN IF NOT EXISTS height int NOT NULL DEFAULT 700;

-- Free-standing cinematic frames (not attached to a topic)
CREATE TABLE IF NOT EXISTS public.free_frames (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  admin_name text,
  x double precision NOT NULL DEFAULT 0,
  y double precision NOT NULL DEFAULT 0,
  width int NOT NULL DEFAULT 1600,
  height int NOT NULL DEFAULT 900,
  zoom double precision NOT NULL DEFAULT 1,
  rotation double precision NOT NULL DEFAULT 0,
  label text,
  background_color text,
  background_url text,
  opacity double precision NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.free_frames TO authenticated;
GRANT ALL ON public.free_frames TO service_role;
ALTER TABLE public.free_frames ENABLE ROW LEVEL SECURITY;
CREATE POLICY "free_frames tenant read" ON public.free_frames FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), admin_name));
CREATE POLICY "free_frames tenant write" ON public.free_frames FOR ALL TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name))
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name));
CREATE TRIGGER free_frames_updated_at BEFORE UPDATE ON public.free_frames
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Presentation path steps (topic | subframe | free)
CREATE TABLE IF NOT EXISTS public.presentation_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  admin_name text,
  step_index int NOT NULL DEFAULT 0,
  kind text NOT NULL CHECK (kind IN ('topic','subframe','free')),
  ref_id uuid NOT NULL,
  hold_ms int NOT NULL DEFAULT 0,
  enter_transition text NOT NULL DEFAULT 'zoom',
  label text,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.presentation_steps TO authenticated;
GRANT ALL ON public.presentation_steps TO service_role;
ALTER TABLE public.presentation_steps ENABLE ROW LEVEL SECURITY;
CREATE POLICY "presentation_steps tenant read" ON public.presentation_steps FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), admin_name));
CREATE POLICY "presentation_steps tenant write" ON public.presentation_steps FOR ALL TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name))
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name));
CREATE INDEX IF NOT EXISTS idx_presentation_steps_course_order ON public.presentation_steps (course_id, step_index);
CREATE TRIGGER presentation_steps_updated_at BEFORE UPDATE ON public.presentation_steps
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Backfill: seed a step per existing topic_frame for any course lacking steps
INSERT INTO public.presentation_steps (course_id, admin_name, step_index, kind, ref_id, enter_transition)
SELECT f.course_id, f.admin_name, f.order_index, 'topic', f.id, COALESCE(f.enter_transition,'zoom')
FROM public.topic_frames f
WHERE NOT EXISTS (
  SELECT 1 FROM public.presentation_steps s WHERE s.course_id = f.course_id
);
