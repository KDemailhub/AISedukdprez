-- Drop the public access policy for courses
DROP POLICY IF EXISTS "Anyone can view courses" ON public.courses;

-- Create policy so users can only view their own courses
CREATE POLICY "Users can view their own courses"
ON public.courses
FOR SELECT
USING (auth.uid() = user_id);

-- Also update topics table to restrict access to course owners only
DROP POLICY IF EXISTS "Anyone can view topics" ON public.topics;

CREATE POLICY "Users can view their own topics"
ON public.topics
FOR SELECT
USING (auth.uid() = user_id);

-- Update topic_media to only allow access via topic ownership
DROP POLICY IF EXISTS "Anyone can view topic media" ON public.topic_media;

CREATE POLICY "Users can view their own topic media"
ON public.topic_media
FOR SELECT
USING (EXISTS (
  SELECT 1 FROM topics
  WHERE topics.id = topic_media.topic_id
  AND topics.user_id = auth.uid()
));