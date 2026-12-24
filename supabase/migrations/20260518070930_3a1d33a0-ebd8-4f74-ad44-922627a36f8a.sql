
-- ============================================================
-- PHASE 1: RBAC FOUNDATION
-- ============================================================

-- 1. Role enum
DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM
    ('super_admin','admin','editor','media','uploader','presenter','podcast');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Tenants table
CREATE TABLE IF NOT EXISTS public.tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;

-- 3. Extend profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS tenant_id uuid REFERENCES public.tenants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ai_credits_limit int,
  ADD COLUMN IF NOT EXISTS allowed_course_ids uuid[],
  ADD COLUMN IF NOT EXISTS allowed_topic_ids  uuid[];

-- 4. user_roles
CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role, tenant_id)
);
CREATE INDEX IF NOT EXISTS idx_user_roles_user ON public.user_roles(user_id);
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

-- 5. super_admin_scopes
CREATE TABLE IF NOT EXISTS public.super_admin_scopes (
  user_id   uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, tenant_id)
);
ALTER TABLE public.super_admin_scopes ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- HELPER FUNCTIONS (security definer)
-- ============================================================

CREATE OR REPLACE FUNCTION public.has_role(_uid uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = _uid AND role = _role)
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin(_uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = _uid AND role = 'super_admin')
$$;

CREATE OR REPLACE FUNCTION public.current_tenant_slug(_uid uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.slug FROM public.profiles p
  JOIN public.tenants t ON t.id = p.tenant_id
  WHERE p.user_id = _uid LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.can_see_tenant(_uid uuid, _slug text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _slug IS NOT NULL AND (
    public.current_tenant_slug(_uid) = _slug
    OR (
      public.is_super_admin(_uid)
      AND (
        NOT EXISTS(SELECT 1 FROM public.super_admin_scopes WHERE user_id = _uid)
        OR EXISTS(
          SELECT 1 FROM public.super_admin_scopes s
          JOIN public.tenants t ON t.id = s.tenant_id
          WHERE s.user_id = _uid AND t.slug = _slug
        )
      )
    )
  )
$$;

CREATE OR REPLACE FUNCTION public.can_write_tenant(_uid uuid, _slug text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _slug IS NOT NULL AND (
    public.current_tenant_slug(_uid) = _slug
    OR public.is_super_admin(_uid)
  )
$$;

-- Parent-lookup helpers for join tables
CREATE OR REPLACE FUNCTION public.tenant_of_topic(_topic uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT admin_name FROM public.topics WHERE id = _topic
$$;

CREATE OR REPLACE FUNCTION public.tenant_of_media(_media uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT admin_name FROM public.media_items WHERE id = _media
$$;

CREATE OR REPLACE FUNCTION public.tenant_of_album(_album uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT admin_name FROM public.albums WHERE id = _album
$$;

CREATE OR REPLACE FUNCTION public.tenant_of_folder(_folder uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT admin_name FROM public.media_folders WHERE id = _folder
$$;

-- ============================================================
-- RLS on the new tables themselves
-- ============================================================

DROP POLICY IF EXISTS "tenants_select" ON public.tenants;
CREATE POLICY "tenants_select" ON public.tenants FOR SELECT TO authenticated
  USING (public.is_super_admin(auth.uid()) OR slug = public.current_tenant_slug(auth.uid()));

DROP POLICY IF EXISTS "tenants_write" ON public.tenants;
CREATE POLICY "tenants_write" ON public.tenants FOR ALL TO authenticated
  USING (public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_super_admin(auth.uid()));

DROP POLICY IF EXISTS "user_roles_self_select" ON public.user_roles;
CREATE POLICY "user_roles_self_select" ON public.user_roles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_super_admin(auth.uid()));

DROP POLICY IF EXISTS "user_roles_admin_write" ON public.user_roles;
CREATE POLICY "user_roles_admin_write" ON public.user_roles FOR ALL TO authenticated
  USING (public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_super_admin(auth.uid()));

DROP POLICY IF EXISTS "super_admin_scopes_rw" ON public.super_admin_scopes;
CREATE POLICY "super_admin_scopes_rw" ON public.super_admin_scopes FOR ALL TO authenticated
  USING (public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_super_admin(auth.uid()));

-- ============================================================
-- HARDENED RLS on tenant-scoped tables
-- Replaces the old "auth.uid() IS NOT NULL" policies.
-- ============================================================

-- Helper to apply standard tenant policies
-- (we DROP existing permissive policies and replace with strict ones)

-- COURSES
DROP POLICY IF EXISTS "Allow select for authenticated" ON public.courses;
DROP POLICY IF EXISTS "Allow insert for authenticated" ON public.courses;
DROP POLICY IF EXISTS "Allow update for authenticated" ON public.courses;
DROP POLICY IF EXISTS "Allow delete for authenticated" ON public.courses;
CREATE POLICY "courses_select" ON public.courses FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), admin_name));
CREATE POLICY "courses_insert" ON public.courses FOR INSERT TO authenticated
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name) AND public.has_role(auth.uid(),'editor'));
CREATE POLICY "courses_update" ON public.courses FOR UPDATE TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name) AND public.has_role(auth.uid(),'editor'));
CREATE POLICY "courses_delete" ON public.courses FOR DELETE TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name) AND public.has_role(auth.uid(),'editor'));

-- TOPICS
DROP POLICY IF EXISTS "Allow select for authenticated" ON public.topics;
DROP POLICY IF EXISTS "Allow insert for authenticated" ON public.topics;
DROP POLICY IF EXISTS "Allow update for authenticated" ON public.topics;
DROP POLICY IF EXISTS "Allow delete for authenticated" ON public.topics;
CREATE POLICY "topics_select" ON public.topics FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), admin_name));
CREATE POLICY "topics_insert" ON public.topics FOR INSERT TO authenticated
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name) AND public.has_role(auth.uid(),'editor'));
CREATE POLICY "topics_update" ON public.topics FOR UPDATE TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name) AND public.has_role(auth.uid(),'editor'));
CREATE POLICY "topics_delete" ON public.topics FOR DELETE TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name) AND public.has_role(auth.uid(),'editor'));

-- MEDIA_ITEMS
DROP POLICY IF EXISTS "Allow select for authenticated" ON public.media_items;
DROP POLICY IF EXISTS "Allow insert for authenticated" ON public.media_items;
DROP POLICY IF EXISTS "Allow update for authenticated" ON public.media_items;
DROP POLICY IF EXISTS "Allow delete for authenticated" ON public.media_items;
CREATE POLICY "media_items_select" ON public.media_items FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), admin_name));
CREATE POLICY "media_items_insert" ON public.media_items FOR INSERT TO authenticated
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name)
    AND (public.has_role(auth.uid(),'editor') OR public.has_role(auth.uid(),'media') OR public.has_role(auth.uid(),'uploader')));
CREATE POLICY "media_items_update" ON public.media_items FOR UPDATE TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name)
    AND (public.has_role(auth.uid(),'editor') OR public.has_role(auth.uid(),'media') OR public.has_role(auth.uid(),'uploader')));
CREATE POLICY "media_items_delete" ON public.media_items FOR DELETE TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name)
    AND (public.has_role(auth.uid(),'editor') OR public.has_role(auth.uid(),'media')));

-- MEDIA_FOLDERS
DROP POLICY IF EXISTS "Allow select for authenticated" ON public.media_folders;
DROP POLICY IF EXISTS "Allow insert for authenticated" ON public.media_folders;
DROP POLICY IF EXISTS "Allow update for authenticated" ON public.media_folders;
DROP POLICY IF EXISTS "Allow delete for authenticated" ON public.media_folders;
CREATE POLICY "media_folders_select" ON public.media_folders FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), admin_name));
CREATE POLICY "media_folders_write" ON public.media_folders FOR ALL TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name))
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name));

-- ALBUMS
DROP POLICY IF EXISTS "Allow select for authenticated" ON public.albums;
DROP POLICY IF EXISTS "Allow insert for authenticated" ON public.albums;
DROP POLICY IF EXISTS "Allow update for authenticated" ON public.albums;
DROP POLICY IF EXISTS "Allow delete for authenticated" ON public.albums;
CREATE POLICY "albums_select" ON public.albums FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), admin_name));
CREATE POLICY "albums_write" ON public.albums FOR ALL TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name)
    AND (public.has_role(auth.uid(),'editor') OR public.has_role(auth.uid(),'media')))
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name)
    AND (public.has_role(auth.uid(),'editor') OR public.has_role(auth.uid(),'media')));

-- COURSE_TEMPLATES
DROP POLICY IF EXISTS "Allow select for authenticated" ON public.course_templates;
DROP POLICY IF EXISTS "Allow insert for authenticated" ON public.course_templates;
DROP POLICY IF EXISTS "Allow update for authenticated" ON public.course_templates;
DROP POLICY IF EXISTS "Allow delete for authenticated" ON public.course_templates;
CREATE POLICY "course_templates_select" ON public.course_templates FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), admin_name));
CREATE POLICY "course_templates_write" ON public.course_templates FOR ALL TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name) AND public.has_role(auth.uid(),'editor'))
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name) AND public.has_role(auth.uid(),'editor'));

-- PODCAST_PLAYS
DROP POLICY IF EXISTS "Allow select for authenticated" ON public.podcast_plays;
DROP POLICY IF EXISTS "Allow insert for authenticated" ON public.podcast_plays;
DROP POLICY IF EXISTS "Allow update for authenticated" ON public.podcast_plays;
DROP POLICY IF EXISTS "Allow delete for authenticated" ON public.podcast_plays;
CREATE POLICY "podcast_plays_select" ON public.podcast_plays FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), admin_name));
CREATE POLICY "podcast_plays_insert" ON public.podcast_plays FOR INSERT TO authenticated
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name));
CREATE POLICY "podcast_plays_update" ON public.podcast_plays FOR UPDATE TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name));

-- KNOWLEDGE_RESOURCES
DROP POLICY IF EXISTS "Allow select for authenticated" ON public.knowledge_resources;
DROP POLICY IF EXISTS "Allow insert for authenticated" ON public.knowledge_resources;
DROP POLICY IF EXISTS "Allow update for authenticated" ON public.knowledge_resources;
DROP POLICY IF EXISTS "Allow delete for authenticated" ON public.knowledge_resources;
CREATE POLICY "knowledge_resources_select" ON public.knowledge_resources FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), admin_name));
CREATE POLICY "knowledge_resources_write" ON public.knowledge_resources FOR ALL TO authenticated
  USING (public.can_write_tenant(auth.uid(), admin_name) AND public.has_role(auth.uid(),'editor'))
  WITH CHECK (public.can_write_tenant(auth.uid(), admin_name) AND public.has_role(auth.uid(),'editor'));

-- ============================================================
-- JOIN TABLES (no admin_name — inherit via parent)
-- ============================================================

-- TOPIC_MEDIA
DROP POLICY IF EXISTS "Allow select for authenticated" ON public.topic_media;
DROP POLICY IF EXISTS "Allow insert for authenticated" ON public.topic_media;
DROP POLICY IF EXISTS "Allow update for authenticated" ON public.topic_media;
DROP POLICY IF EXISTS "Allow delete for authenticated" ON public.topic_media;
CREATE POLICY "topic_media_select" ON public.topic_media FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), public.tenant_of_topic(topic_id)));
CREATE POLICY "topic_media_write" ON public.topic_media FOR ALL TO authenticated
  USING (public.can_write_tenant(auth.uid(), public.tenant_of_topic(topic_id)))
  WITH CHECK (public.can_write_tenant(auth.uid(), public.tenant_of_topic(topic_id)));

-- ALBUM_MEDIA
DROP POLICY IF EXISTS "Allow select for authenticated" ON public.album_media;
DROP POLICY IF EXISTS "Allow insert for authenticated" ON public.album_media;
DROP POLICY IF EXISTS "Allow update for authenticated" ON public.album_media;
DROP POLICY IF EXISTS "Allow delete for authenticated" ON public.album_media;
CREATE POLICY "album_media_select" ON public.album_media FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), public.tenant_of_album(album_id)));
CREATE POLICY "album_media_write" ON public.album_media FOR ALL TO authenticated
  USING (public.can_write_tenant(auth.uid(), public.tenant_of_album(album_id)))
  WITH CHECK (public.can_write_tenant(auth.uid(), public.tenant_of_album(album_id)));

-- MEDIA_FOLDER_ITEMS
DROP POLICY IF EXISTS "Allow select for authenticated" ON public.media_folder_items;
DROP POLICY IF EXISTS "Allow insert for authenticated" ON public.media_folder_items;
DROP POLICY IF EXISTS "Allow update for authenticated" ON public.media_folder_items;
DROP POLICY IF EXISTS "Allow delete for authenticated" ON public.media_folder_items;
CREATE POLICY "media_folder_items_select" ON public.media_folder_items FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), public.tenant_of_folder(folder_id)));
CREATE POLICY "media_folder_items_write" ON public.media_folder_items FOR ALL TO authenticated
  USING (public.can_write_tenant(auth.uid(), public.tenant_of_folder(folder_id)))
  WITH CHECK (public.can_write_tenant(auth.uid(), public.tenant_of_folder(folder_id)));

-- MEDIA_TAGS
DROP POLICY IF EXISTS "Allow select for authenticated" ON public.media_tags;
DROP POLICY IF EXISTS "Allow insert for authenticated" ON public.media_tags;
DROP POLICY IF EXISTS "Allow update for authenticated" ON public.media_tags;
DROP POLICY IF EXISTS "Allow delete for authenticated" ON public.media_tags;
CREATE POLICY "media_tags_select" ON public.media_tags FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), public.tenant_of_media(media_id)));
CREATE POLICY "media_tags_write" ON public.media_tags FOR ALL TO authenticated
  USING (public.can_write_tenant(auth.uid(), public.tenant_of_media(media_id)))
  WITH CHECK (public.can_write_tenant(auth.uid(), public.tenant_of_media(media_id)));

-- SENTENCE_MEDIA_LINKS
DROP POLICY IF EXISTS "Allow select for authenticated" ON public.sentence_media_links;
DROP POLICY IF EXISTS "Allow insert for authenticated" ON public.sentence_media_links;
DROP POLICY IF EXISTS "Allow update for authenticated" ON public.sentence_media_links;
DROP POLICY IF EXISTS "Allow delete for authenticated" ON public.sentence_media_links;
CREATE POLICY "sentence_media_links_select" ON public.sentence_media_links FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), public.tenant_of_topic(topic_id)));
CREATE POLICY "sentence_media_links_write" ON public.sentence_media_links FOR ALL TO authenticated
  USING (public.can_write_tenant(auth.uid(), public.tenant_of_topic(topic_id)))
  WITH CHECK (public.can_write_tenant(auth.uid(), public.tenant_of_topic(topic_id)));

-- COURSE_KB_LINKS (uses course_id)
DROP POLICY IF EXISTS "Allow select for authenticated" ON public.course_kb_links;
DROP POLICY IF EXISTS "Allow insert for authenticated" ON public.course_kb_links;
DROP POLICY IF EXISTS "Allow update for authenticated" ON public.course_kb_links;
DROP POLICY IF EXISTS "Allow delete for authenticated" ON public.course_kb_links;
CREATE POLICY "course_kb_links_select" ON public.course_kb_links FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.courses c WHERE c.id = course_id AND public.can_see_tenant(auth.uid(), c.admin_name)));
CREATE POLICY "course_kb_links_write" ON public.course_kb_links FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.courses c WHERE c.id = course_id AND public.can_write_tenant(auth.uid(), c.admin_name)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.courses c WHERE c.id = course_id AND public.can_write_tenant(auth.uid(), c.admin_name)));

-- ============================================================
-- INDEXES
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_topics_course_sort ON public.topics(course_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_topics_admin       ON public.topics(admin_name) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_media_admin        ON public.media_items(admin_name) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_courses_admin      ON public.courses(admin_name) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_podcast_plays_topic ON public.podcast_plays(topic_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_profiles_tenant    ON public.profiles(tenant_id);
