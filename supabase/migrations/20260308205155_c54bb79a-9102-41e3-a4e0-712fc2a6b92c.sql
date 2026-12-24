
-- 1. Add DELETE policies on media_items, courses, topics
CREATE POLICY "Allow delete on media_items"
ON public.media_items
FOR DELETE
TO anon, authenticated
USING (true);

CREATE POLICY "Allow delete on courses"
ON public.courses
FOR DELETE
TO anon, authenticated
USING (true);

CREATE POLICY "Allow delete on topics"
ON public.topics
FOR DELETE
TO anon, authenticated
USING (true);

-- 2. Consolidate sentence_media_links: drop 8 redundant policies, add single ALL
DROP POLICY IF EXISTS "Allow anonymous delete from sentence_media_links" ON public.sentence_media_links;
DROP POLICY IF EXISTS "Allow anonymous insert to sentence_media_links" ON public.sentence_media_links;
DROP POLICY IF EXISTS "Allow anonymous read access to sentence_media_links" ON public.sentence_media_links;
DROP POLICY IF EXISTS "Allow anonymous update to sentence_media_links" ON public.sentence_media_links;
DROP POLICY IF EXISTS "Anyone can view sentence media links" ON public.sentence_media_links;
DROP POLICY IF EXISTS "Authenticated users can delete sentence media links" ON public.sentence_media_links;
DROP POLICY IF EXISTS "Authenticated users can insert sentence media links" ON public.sentence_media_links;
DROP POLICY IF EXISTS "Authenticated users can update sentence media links" ON public.sentence_media_links;

CREATE POLICY "Allow all access to sentence_media_links"
ON public.sentence_media_links
FOR ALL
TO anon, authenticated
USING (true)
WITH CHECK (true);
