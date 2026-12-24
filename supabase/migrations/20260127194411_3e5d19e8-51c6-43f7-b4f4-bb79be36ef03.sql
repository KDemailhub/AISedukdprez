-- Drop existing restrictive RLS policies on courses
DROP POLICY IF EXISTS "Users can create their own courses" ON public.courses;
DROP POLICY IF EXISTS "Users can delete their own courses" ON public.courses;
DROP POLICY IF EXISTS "Users can update their own courses" ON public.courses;
DROP POLICY IF EXISTS "Users can view their own courses" ON public.courses;

-- Create shared access policies for courses (all authenticated users)
CREATE POLICY "Authenticated users can view all courses" 
ON public.courses FOR SELECT 
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can create courses" 
ON public.courses FOR INSERT 
TO authenticated
WITH CHECK (true);

CREATE POLICY "Authenticated users can update courses" 
ON public.courses FOR UPDATE 
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can delete courses" 
ON public.courses FOR DELETE 
TO authenticated
USING (true);

-- Drop existing restrictive RLS policies on topics
DROP POLICY IF EXISTS "Users can create their own topics" ON public.topics;
DROP POLICY IF EXISTS "Users can delete their own topics" ON public.topics;
DROP POLICY IF EXISTS "Users can update their own topics" ON public.topics;
DROP POLICY IF EXISTS "Users can view their own topics" ON public.topics;

-- Create shared access policies for topics
CREATE POLICY "Authenticated users can view all topics" 
ON public.topics FOR SELECT 
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can create topics" 
ON public.topics FOR INSERT 
TO authenticated
WITH CHECK (true);

CREATE POLICY "Authenticated users can update topics" 
ON public.topics FOR UPDATE 
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can delete topics" 
ON public.topics FOR DELETE 
TO authenticated
USING (true);

-- Drop existing restrictive RLS policies on media_items
DROP POLICY IF EXISTS "Users can delete their own media" ON public.media_items;
DROP POLICY IF EXISTS "Users can update their own media" ON public.media_items;
DROP POLICY IF EXISTS "Users can upload their own media" ON public.media_items;
DROP POLICY IF EXISTS "Users can view their own media" ON public.media_items;

-- Create shared access policies for media_items
CREATE POLICY "Authenticated users can view all media" 
ON public.media_items FOR SELECT 
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can upload media" 
ON public.media_items FOR INSERT 
TO authenticated
WITH CHECK (true);

CREATE POLICY "Authenticated users can update media" 
ON public.media_items FOR UPDATE 
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can delete media" 
ON public.media_items FOR DELETE 
TO authenticated
USING (true);

-- Drop existing restrictive RLS policies on media_tags
DROP POLICY IF EXISTS "Media owners can manage tags" ON public.media_tags;
DROP POLICY IF EXISTS "Users can view their own media tags" ON public.media_tags;

-- Create shared access policies for media_tags
CREATE POLICY "Authenticated users can view all tags" 
ON public.media_tags FOR SELECT 
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can manage tags" 
ON public.media_tags FOR ALL 
TO authenticated
USING (true);

-- Drop existing restrictive RLS policies on topic_media
DROP POLICY IF EXISTS "Topic owners can manage topic media" ON public.topic_media;
DROP POLICY IF EXISTS "Users can view their own topic media" ON public.topic_media;

-- Create shared access policies for topic_media
CREATE POLICY "Authenticated users can view all topic media" 
ON public.topic_media FOR SELECT 
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can manage topic media" 
ON public.topic_media FOR ALL 
TO authenticated
USING (true);