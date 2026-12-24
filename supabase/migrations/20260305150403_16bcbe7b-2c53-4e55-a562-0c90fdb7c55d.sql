-- Fix media items uploaded by 'patients' user that have NULL admin_name
-- These were uploaded before the getAdminName fallback fix
UPDATE media_items 
SET admin_name = 'patients' 
WHERE admin_name IS NULL 
  AND id IN (
    '34bdf2a2-9b76-4b2b-aa77-b92447d91375',
    '819204f5-3db1-4ad5-b32e-7e6d034a9adc',
    '3c1758fa-3d95-4d00-b20b-3eefbc8a2398',
    'f445151c-2819-4cf8-bb7a-5d4c1d2fc917',
    '51933733-7e15-4eed-9990-9d5af5598a74',
    'def61ece-f19e-4f95-8b3b-501687d20496',
    'fbe0810a-547d-44d7-981e-37bce99c9060',
    'a7c42d0c-f3ab-4901-8c06-87b9f57474cf',
    'e3749f5d-fdec-4b07-be64-9365be71de37',
    '15d21257-f169-4063-a815-b89b3fff1209',
    '96ba6d91-5c9f-488b-b061-c8424386ba3a',
    '4f9def3e-2d1c-45c8-a126-02089977da5a',
    '00701ff8-f4c3-48d8-b46a-8e3a26accd4d'
  );