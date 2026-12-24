-- =========================================================
-- 1) Telemetry: app_events
-- =========================================================
CREATE TABLE IF NOT EXISTS public.app_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  admin_name text,
  event_type text NOT NULL,
  payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON public.app_events TO authenticated;
GRANT ALL ON public.app_events TO service_role;

ALTER TABLE public.app_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS app_events_insert_self ON public.app_events;
CREATE POLICY app_events_insert_self ON public.app_events
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() OR user_id IS NULL);

DROP POLICY IF EXISTS app_events_super_select ON public.app_events;
CREATE POLICY app_events_super_select ON public.app_events
  FOR SELECT TO authenticated
  USING (is_super_admin(auth.uid()));

CREATE INDEX IF NOT EXISTS idx_app_events_created ON public.app_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_events_tenant_type ON public.app_events(admin_name, event_type, created_at DESC);

-- =========================================================
-- 2) Topic revisions (append-only history)
-- =========================================================
CREATE TABLE IF NOT EXISTS public.topic_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id uuid NOT NULL,
  admin_name text,
  title text,
  content text,
  podcast_script text,
  saved_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, DELETE ON public.topic_revisions TO authenticated;
GRANT ALL ON public.topic_revisions TO service_role;

ALTER TABLE public.topic_revisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS topic_revisions_select ON public.topic_revisions;
CREATE POLICY topic_revisions_select ON public.topic_revisions
  FOR SELECT TO authenticated
  USING (can_see_tenant(auth.uid(), admin_name));

DROP POLICY IF EXISTS topic_revisions_insert ON public.topic_revisions;
CREATE POLICY topic_revisions_insert ON public.topic_revisions
  FOR INSERT TO authenticated
  WITH CHECK (can_write_tenant(auth.uid(), admin_name) AND has_role(auth.uid(), 'editor'::app_role));

DROP POLICY IF EXISTS topic_revisions_delete ON public.topic_revisions;
CREATE POLICY topic_revisions_delete ON public.topic_revisions
  FOR DELETE TO authenticated
  USING (can_write_tenant(auth.uid(), admin_name) AND has_role(auth.uid(), 'editor'::app_role));

CREATE INDEX IF NOT EXISTS idx_topic_revisions_topic ON public.topic_revisions(topic_id, created_at DESC);

-- Keep only the latest 20 revisions per topic
CREATE OR REPLACE FUNCTION public.trim_topic_revisions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.topic_revisions
   WHERE topic_id = NEW.topic_id
     AND id NOT IN (
       SELECT id FROM public.topic_revisions
        WHERE topic_id = NEW.topic_id
        ORDER BY created_at DESC
        LIMIT 20
     );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_trim_topic_revisions ON public.topic_revisions;
CREATE TRIGGER trg_trim_topic_revisions
AFTER INSERT ON public.topic_revisions
FOR EACH ROW EXECUTE FUNCTION public.trim_topic_revisions();

-- =========================================================
-- 3) AI prompt presets (per-tenant)
-- =========================================================
CREATE TABLE IF NOT EXISTS public.ai_prompt_presets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_name text,
  name text NOT NULL,
  scope text NOT NULL DEFAULT 'editor',
  prompt text NOT NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_prompt_presets TO authenticated;
GRANT ALL ON public.ai_prompt_presets TO service_role;

ALTER TABLE public.ai_prompt_presets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_prompt_presets_select ON public.ai_prompt_presets;
CREATE POLICY ai_prompt_presets_select ON public.ai_prompt_presets
  FOR SELECT TO authenticated
  USING (can_see_tenant(auth.uid(), admin_name));

DROP POLICY IF EXISTS ai_prompt_presets_write ON public.ai_prompt_presets;
CREATE POLICY ai_prompt_presets_write ON public.ai_prompt_presets
  FOR ALL TO authenticated
  USING (can_write_tenant(auth.uid(), admin_name) AND has_role(auth.uid(), 'editor'::app_role))
  WITH CHECK (can_write_tenant(auth.uid(), admin_name) AND has_role(auth.uid(), 'editor'::app_role));

CREATE INDEX IF NOT EXISTS idx_ai_prompt_presets_tenant ON public.ai_prompt_presets(admin_name);

DROP TRIGGER IF EXISTS trg_ai_prompt_presets_updated ON public.ai_prompt_presets;
CREATE TRIGGER trg_ai_prompt_presets_updated
BEFORE UPDATE ON public.ai_prompt_presets
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- =========================================================
-- 4) Additive columns
-- =========================================================
ALTER TABLE public.media_items ADD COLUMN IF NOT EXISTS metadata jsonb;
ALTER TABLE public.media_items ADD COLUMN IF NOT EXISTS checksum text;
CREATE INDEX IF NOT EXISTS idx_media_items_checksum ON public.media_items(admin_name, checksum) WHERE checksum IS NOT NULL;

ALTER TABLE public.topics ADD COLUMN IF NOT EXISTS presenter_notes text;