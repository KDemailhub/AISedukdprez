
-- Phase 2: Add admin_name column to core tables for multi-admin data isolation

-- Add admin_name to media_items
ALTER TABLE public.media_items ADD COLUMN admin_name text DEFAULT null;

-- Add admin_name to courses
ALTER TABLE public.courses ADD COLUMN admin_name text DEFAULT null;

-- Add admin_name to topics
ALTER TABLE public.topics ADD COLUMN admin_name text DEFAULT null;

-- Add admin_name to albums
ALTER TABLE public.albums ADD COLUMN admin_name text DEFAULT null;

-- Add admin_name to media_folders
ALTER TABLE public.media_folders ADD COLUMN admin_name text DEFAULT null;

-- Create indexes for efficient filtering by admin_name
CREATE INDEX idx_media_items_admin_name ON public.media_items(admin_name);
CREATE INDEX idx_courses_admin_name ON public.courses(admin_name);
CREATE INDEX idx_topics_admin_name ON public.topics(admin_name);
CREATE INDEX idx_albums_admin_name ON public.albums(admin_name);
CREATE INDEX idx_media_folders_admin_name ON public.media_folders(admin_name);
