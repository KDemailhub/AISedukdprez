-- Drop the existing restrictive upload policy
DROP POLICY IF EXISTS "Authenticated users can upload media" ON storage.objects;

-- Create a new policy that allows all uploads to the media bucket
-- Security is handled at the application layer via LicenseGate
CREATE POLICY "Anyone can upload media files"
ON storage.objects FOR INSERT
WITH CHECK (bucket_id = 'media');

-- Update the update policy to allow all users (application-layer auth)
DROP POLICY IF EXISTS "Users can update their own media files" ON storage.objects;
CREATE POLICY "Anyone can update media files"
ON storage.objects FOR UPDATE
USING (bucket_id = 'media')
WITH CHECK (bucket_id = 'media');

-- Update the delete policy to allow all users (application-layer auth)  
DROP POLICY IF EXISTS "Users can delete their own media files" ON storage.objects;
CREATE POLICY "Anyone can delete media files"
ON storage.objects FOR DELETE
USING (bucket_id = 'media');