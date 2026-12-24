
-- Course Templates table
CREATE TABLE public.course_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text DEFAULT '',
  template_data jsonb NOT NULL,
  admin_name text,
  created_by text,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE public.course_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow select for authenticated" ON public.course_templates FOR SELECT TO anon, authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY "Allow insert for authenticated" ON public.course_templates FOR INSERT TO anon, authenticated WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Allow update for authenticated" ON public.course_templates FOR UPDATE TO anon, authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY "Allow delete for authenticated" ON public.course_templates FOR DELETE TO anon, authenticated USING (auth.uid() IS NOT NULL);

-- Podcast Plays table
CREATE TABLE public.podcast_plays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id uuid NOT NULL,
  course_id uuid NOT NULL,
  played_by text,
  duration_seconds integer DEFAULT 0,
  completed boolean DEFAULT false,
  admin_name text,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE public.podcast_plays ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow select for authenticated" ON public.podcast_plays FOR SELECT TO anon, authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY "Allow insert for authenticated" ON public.podcast_plays FOR INSERT TO anon, authenticated WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Allow update for authenticated" ON public.podcast_plays FOR UPDATE TO anon, authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY "Allow delete for authenticated" ON public.podcast_plays FOR DELETE TO anon, authenticated USING (auth.uid() IS NOT NULL);

ALTER PUBLICATION supabase_realtime ADD TABLE public.podcast_plays;
