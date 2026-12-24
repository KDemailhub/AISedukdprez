
-- Remove foreign key constraints that reference auth.users
-- This is required because the application uses license-based authentication
-- with workspace user IDs, not Supabase Auth

ALTER TABLE public.courses DROP CONSTRAINT IF EXISTS courses_user_id_fkey;
ALTER TABLE public.topics DROP CONSTRAINT IF EXISTS topics_user_id_fkey;
ALTER TABLE public.media_items DROP CONSTRAINT IF EXISTS media_items_user_id_fkey;
