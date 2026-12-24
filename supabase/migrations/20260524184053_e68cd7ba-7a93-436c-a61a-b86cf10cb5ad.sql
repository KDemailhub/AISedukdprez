DROP POLICY IF EXISTS "Anyone can delete media files" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can update media files" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can upload media files" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can view media files" ON storage.objects;
DROP POLICY IF EXISTS "media_select_authenticated" ON storage.objects;