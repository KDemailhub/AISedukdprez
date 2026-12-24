CREATE TABLE public.media_items_url_backup_20260904 AS
SELECT id, storage_path, public_url, now() AS captured_at FROM public.media_items;

ALTER TABLE public.media_items_url_backup_20260904 ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.media_items
  ADD COLUMN IF NOT EXISTS file_missing boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS file_missing_checked_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_media_items_file_missing
  ON public.media_items (admin_name) WHERE file_missing;