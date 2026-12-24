
-- 1. Make course_id nullable on knowledge_resources
ALTER TABLE knowledge_resources ALTER COLUMN course_id DROP NOT NULL;

-- 2. Add admin_name and created_by columns
ALTER TABLE knowledge_resources ADD COLUMN IF NOT EXISTS admin_name text;
ALTER TABLE knowledge_resources ADD COLUMN IF NOT EXISTS created_by text;

-- 3. Create course_kb_links junction table
CREATE TABLE IF NOT EXISTS course_kb_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kb_entry_id uuid NOT NULL REFERENCES knowledge_resources(id) ON DELETE CASCADE,
  course_id uuid NOT NULL,
  linked_by text,
  linked_at timestamptz DEFAULT now(),
  UNIQUE(kb_entry_id, course_id)
);

-- 4. Enable RLS on course_kb_links
ALTER TABLE course_kb_links ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow all access to course_kb_links" ON course_kb_links
  FOR ALL USING (true) WITH CHECK (true);

-- 5. Migrate existing data: copy links to junction table
INSERT INTO course_kb_links (kb_entry_id, course_id)
SELECT id, course_id FROM knowledge_resources WHERE course_id IS NOT NULL
ON CONFLICT DO NOTHING;

-- 6. Backfill admin_name from courses
UPDATE knowledge_resources SET admin_name = (
  SELECT c.admin_name FROM courses c WHERE c.id = knowledge_resources.course_id
) WHERE admin_name IS NULL AND course_id IS NOT NULL;
