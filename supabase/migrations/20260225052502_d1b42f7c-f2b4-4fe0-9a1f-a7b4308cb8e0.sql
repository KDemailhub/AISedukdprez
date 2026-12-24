
-- Add podcast_script column to topics
ALTER TABLE public.topics ADD COLUMN podcast_script text DEFAULT NULL;

-- Knowledge resources table for per-course knowledge base
CREATE TABLE public.knowledge_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL,
  resource_type text NOT NULL,
  resource_id uuid NOT NULL,
  notes text DEFAULT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(course_id, resource_type, resource_id)
);

ALTER TABLE public.knowledge_resources ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow all access to knowledge_resources"
  ON public.knowledge_resources FOR ALL
  USING (true) WITH CHECK (true);
