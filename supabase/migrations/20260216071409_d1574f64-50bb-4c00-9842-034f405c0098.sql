
-- Virtual folders for media organization
CREATE TABLE public.media_folders (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  name TEXT NOT NULL,
  parent_id UUID REFERENCES public.media_folders(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.media_folders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow all access to media_folders"
ON public.media_folders
FOR ALL
USING (true)
WITH CHECK (true);

-- Junction table: media items in folders
CREATE TABLE public.media_folder_items (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  folder_id UUID NOT NULL REFERENCES public.media_folders(id) ON DELETE CASCADE,
  media_id UUID NOT NULL REFERENCES public.media_items(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(folder_id, media_id)
);

ALTER TABLE public.media_folder_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow all access to media_folder_items"
ON public.media_folder_items
FOR ALL
USING (true)
WITH CHECK (true);

-- Trigger for updated_at on media_folders
CREATE TRIGGER update_media_folders_updated_at
BEFORE UPDATE ON public.media_folders
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();
