-- Add podcast_mode column to topics table for enabling TTS playback
ALTER TABLE public.topics
ADD COLUMN IF NOT EXISTS podcast_mode BOOLEAN NOT NULL DEFAULT false;

-- Create table to store sentence-to-media links for podcast mode
CREATE TABLE IF NOT EXISTS public.sentence_media_links (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  topic_id UUID NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  media_id UUID NOT NULL REFERENCES public.media_items(id) ON DELETE CASCADE,
  sentence_index INTEGER NOT NULL,
  sentence_text TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(topic_id, sentence_index)
);

-- Enable RLS on sentence_media_links
ALTER TABLE public.sentence_media_links ENABLE ROW LEVEL SECURITY;

-- RLS policies for sentence_media_links (public read for presentation, authenticated write)
CREATE POLICY "Anyone can view sentence media links"
ON public.sentence_media_links
FOR SELECT
USING (true);

CREATE POLICY "Authenticated users can insert sentence media links"
ON public.sentence_media_links
FOR INSERT
TO authenticated
WITH CHECK (true);

CREATE POLICY "Authenticated users can update sentence media links"
ON public.sentence_media_links
FOR UPDATE
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can delete sentence media links"
ON public.sentence_media_links
FOR DELETE
TO authenticated
USING (true);

-- Add index for faster queries
CREATE INDEX IF NOT EXISTS idx_sentence_media_links_topic_id ON public.sentence_media_links(topic_id);
CREATE INDEX IF NOT EXISTS idx_sentence_media_links_media_id ON public.sentence_media_links(media_id);