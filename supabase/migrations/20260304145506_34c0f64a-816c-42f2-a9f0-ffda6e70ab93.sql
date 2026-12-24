
-- Move any folder items from duplicate inkd-uploads root folders to the oldest one
-- Then delete the duplicates

-- First, move any media_folder_items from duplicate folders to the oldest root folder's date subfolder
-- The oldest root folder is 2fcb78e3-5bc1-434a-be99-68594ecce8d9
-- Duplicates: 5068344c, b922292c, a49f03c9

-- Move folder items that reference duplicate root folders
UPDATE media_folder_items 
SET folder_id = '2fcb78e3-5bc1-434a-be99-68594ecce8d9'
WHERE folder_id IN (
  '5068344c-3e63-43a0-ae8b-f89855598601',
  'b922292c-46bc-44d6-bbfc-f3ec3381fb5f',
  'a49f03c9-5207-4ab2-841d-c2b8f226cf34'
);

-- Move any subfolders that reference duplicate root folders
UPDATE media_folders 
SET parent_id = '2fcb78e3-5bc1-434a-be99-68594ecce8d9'
WHERE parent_id IN (
  '5068344c-3e63-43a0-ae8b-f89855598601',
  'b922292c-46bc-44d6-bbfc-f3ec3381fb5f',
  'a49f03c9-5207-4ab2-841d-c2b8f226cf34'
);

-- Delete the duplicate root folders
DELETE FROM media_folders 
WHERE id IN (
  '5068344c-3e63-43a0-ae8b-f89855598601',
  'b922292c-46bc-44d6-bbfc-f3ec3381fb5f',
  'a49f03c9-5207-4ab2-841d-c2b8f226cf34'
);

-- Add a unique constraint to prevent future duplicates
-- (name + parent_id + admin_name should be unique for root folders)
CREATE UNIQUE INDEX IF NOT EXISTS idx_media_folders_unique_root 
ON media_folders (name, admin_name) 
WHERE parent_id IS NULL;
