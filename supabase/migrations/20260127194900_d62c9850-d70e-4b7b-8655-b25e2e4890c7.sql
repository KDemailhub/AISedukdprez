-- Drop existing policies that require authenticated role
DROP POLICY IF EXISTS "Authenticated users can view all courses" ON public.courses;
DROP POLICY IF EXISTS "Authenticated users can create courses" ON public.courses;
DROP POLICY IF EXISTS "Authenticated users can update courses" ON public.courses;
DROP POLICY IF EXISTS "Authenticated users can delete courses" ON public.courses;

DROP POLICY IF EXISTS "Authenticated users can view all topics" ON public.topics;
DROP POLICY IF EXISTS "Authenticated users can create topics" ON public.topics;
DROP POLICY IF EXISTS "Authenticated users can update topics" ON public.topics;
DROP POLICY IF EXISTS "Authenticated users can delete topics" ON public.topics;

DROP POLICY IF EXISTS "Authenticated users can view all media" ON public.media_items;
DROP POLICY IF EXISTS "Authenticated users can upload media" ON public.media_items;
DROP POLICY IF EXISTS "Authenticated users can update media" ON public.media_items;
DROP POLICY IF EXISTS "Authenticated users can delete media" ON public.media_items;

DROP POLICY IF EXISTS "Authenticated users can view all tags" ON public.media_tags;
DROP POLICY IF EXISTS "Authenticated users can manage tags" ON public.media_tags;

DROP POLICY IF EXISTS "Authenticated users can view all topic media" ON public.topic_media;
DROP POLICY IF EXISTS "Authenticated users can manage topic media" ON public.topic_media;

-- Create policies allowing anon role (license gate protects access in the app)
CREATE POLICY "Allow all access to courses" ON public.courses FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all access to topics" ON public.topics FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all access to media_items" ON public.media_items FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all access to media_tags" ON public.media_tags FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all access to topic_media" ON public.topic_media FOR ALL USING (true) WITH CHECK (true);