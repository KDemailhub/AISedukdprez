-- ================================================================
-- ALBUMS TABLE - for grouping media items into ordered collections
-- ================================================================
CREATE TABLE public.albums (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  cover_media_id UUID REFERENCES public.media_items(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Album media junction table with ordering
CREATE TABLE public.album_media (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  album_id UUID NOT NULL REFERENCES public.albums(id) ON DELETE CASCADE,
  media_id UUID NOT NULL REFERENCES public.media_items(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE (album_id, media_id)
);

-- Create indexes for performance
CREATE INDEX idx_albums_user_id ON public.albums(user_id);
CREATE INDEX idx_album_media_album_id ON public.album_media(album_id);
CREATE INDEX idx_album_media_media_id ON public.album_media(media_id);
CREATE INDEX idx_album_media_sort_order ON public.album_media(album_id, sort_order);

-- Enable RLS
ALTER TABLE public.albums ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.album_media ENABLE ROW LEVEL SECURITY;

-- Albums policies - allow all access (consistent with existing tables)
-- The app enforces role-based access via license file validation
CREATE POLICY "Allow all access to albums"
ON public.albums
FOR ALL
USING (true)
WITH CHECK (true);

CREATE POLICY "Allow all access to album_media"
ON public.album_media
FOR ALL
USING (true)
WITH CHECK (true);

-- Add trigger for updated_at
CREATE TRIGGER update_albums_updated_at
  BEFORE UPDATE ON public.albums
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();