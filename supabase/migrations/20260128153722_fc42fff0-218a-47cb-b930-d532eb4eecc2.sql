-- Add unique constraint on media_tags to prevent duplicates and enable upsert
-- This is essential for the bulkAddTags function to work properly
ALTER TABLE public.media_tags 
ADD CONSTRAINT media_tags_media_id_tag_unique UNIQUE (media_id, tag);

-- Add index on media_id for faster lookups
CREATE INDEX IF NOT EXISTS idx_media_tags_media_id ON public.media_tags(media_id);

-- Add index on tag for faster tag-based queries
CREATE INDEX IF NOT EXISTS idx_media_tags_tag ON public.media_tags(tag);