CREATE TABLE public.topic_script_translations (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  topic_id uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  admin_name text,
  language text NOT NULL,
  sentences jsonb NOT NULL DEFAULT '[]'::jsonb,
  human_edited jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_fingerprint text NOT NULL DEFAULT '',
  source_sentence_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft',
  provider text,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT topic_script_translations_status_check CHECK (status IN ('draft','ready')),
  CONSTRAINT topic_script_translations_unique UNIQUE (topic_id, language)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.topic_script_translations TO authenticated;
GRANT ALL ON public.topic_script_translations TO service_role;

ALTER TABLE public.topic_script_translations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "translations_select" ON public.topic_script_translations
  FOR SELECT TO authenticated
  USING (public.can_see_topic(auth.uid(), topic_id));

CREATE POLICY "translations_insert" ON public.topic_script_translations
  FOR INSERT TO authenticated
  WITH CHECK (public.can_write_topic(auth.uid(), topic_id));

CREATE POLICY "translations_update" ON public.topic_script_translations
  FOR UPDATE TO authenticated
  USING (public.can_write_topic(auth.uid(), topic_id))
  WITH CHECK (public.can_write_topic(auth.uid(), topic_id));

CREATE POLICY "translations_delete" ON public.topic_script_translations
  FOR DELETE TO authenticated
  USING (public.can_write_topic(auth.uid(), topic_id));

CREATE TRIGGER topic_script_translations_updated_at
  BEFORE UPDATE ON public.topic_script_translations
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX idx_topic_script_translations_topic ON public.topic_script_translations(topic_id);