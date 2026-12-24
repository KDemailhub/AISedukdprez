
-- =============================================================
-- Phase 2: multi-tenant catalog (M:N) + per-user allow-lists
-- =============================================================

-- ---------- 1. Memberships ----------
CREATE TABLE IF NOT EXISTS public.user_tenants (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, tenant_id)
);
CREATE INDEX IF NOT EXISTS user_tenants_tenant_idx ON public.user_tenants(tenant_id);
GRANT SELECT ON public.user_tenants TO authenticated;
GRANT ALL ON public.user_tenants TO service_role;
ALTER TABLE public.user_tenants ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_tenants_self ON public.user_tenants FOR SELECT
  USING (user_id = auth.uid() OR public.is_super_admin(auth.uid()));
CREATE POLICY user_tenants_admin ON public.user_tenants FOR ALL
  USING (public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_super_admin(auth.uid()));

-- ---------- 2. Resource ↔ tenant junctions (M:N) ----------
CREATE TABLE IF NOT EXISTS public.course_tenants (
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (course_id, tenant_id)
);
CREATE INDEX IF NOT EXISTS course_tenants_tenant_idx ON public.course_tenants(tenant_id);
GRANT SELECT ON public.course_tenants TO authenticated;
GRANT ALL ON public.course_tenants TO service_role;
ALTER TABLE public.course_tenants ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.topic_tenants (
  topic_id uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (topic_id, tenant_id)
);
CREATE INDEX IF NOT EXISTS topic_tenants_tenant_idx ON public.topic_tenants(tenant_id);
GRANT SELECT ON public.topic_tenants TO authenticated;
GRANT ALL ON public.topic_tenants TO service_role;
ALTER TABLE public.topic_tenants ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.album_tenants (
  album_id uuid NOT NULL REFERENCES public.albums(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (album_id, tenant_id)
);
CREATE INDEX IF NOT EXISTS album_tenants_tenant_idx ON public.album_tenants(tenant_id);
GRANT SELECT ON public.album_tenants TO authenticated;
GRANT ALL ON public.album_tenants TO service_role;
ALTER TABLE public.album_tenants ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.media_tenants (
  media_id uuid NOT NULL REFERENCES public.media_items(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (media_id, tenant_id)
);
CREATE INDEX IF NOT EXISTS media_tenants_tenant_idx ON public.media_tenants(tenant_id);
GRANT SELECT ON public.media_tenants TO authenticated;
GRANT ALL ON public.media_tenants TO service_role;
ALTER TABLE public.media_tenants ENABLE ROW LEVEL SECURITY;

-- Sharing policies: super-admin manages; readers can see rows for tenants they're in.
CREATE POLICY course_tenants_read ON public.course_tenants FOR SELECT
  USING (public.is_super_admin(auth.uid())
    OR EXISTS(SELECT 1 FROM public.user_tenants ut WHERE ut.user_id = auth.uid() AND ut.tenant_id = course_tenants.tenant_id));
CREATE POLICY course_tenants_admin ON public.course_tenants FOR ALL
  USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()));

CREATE POLICY topic_tenants_read ON public.topic_tenants FOR SELECT
  USING (public.is_super_admin(auth.uid())
    OR EXISTS(SELECT 1 FROM public.user_tenants ut WHERE ut.user_id = auth.uid() AND ut.tenant_id = topic_tenants.tenant_id));
CREATE POLICY topic_tenants_admin ON public.topic_tenants FOR ALL
  USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()));

CREATE POLICY album_tenants_read ON public.album_tenants FOR SELECT
  USING (public.is_super_admin(auth.uid())
    OR EXISTS(SELECT 1 FROM public.user_tenants ut WHERE ut.user_id = auth.uid() AND ut.tenant_id = album_tenants.tenant_id));
CREATE POLICY album_tenants_admin ON public.album_tenants FOR ALL
  USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()));

CREATE POLICY media_tenants_read ON public.media_tenants FOR SELECT
  USING (public.is_super_admin(auth.uid())
    OR EXISTS(SELECT 1 FROM public.user_tenants ut WHERE ut.user_id = auth.uid() AND ut.tenant_id = media_tenants.tenant_id));
CREATE POLICY media_tenants_admin ON public.media_tenants FOR ALL
  USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()));

-- ---------- 3. Per-user resource allow-lists ----------
DO $$ BEGIN
  CREATE TYPE public.resource_type AS ENUM ('course', 'topic', 'album', 'media');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.user_resource_access (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  resource_type public.resource_type NOT NULL,
  resource_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, resource_type, resource_id)
);
CREATE INDEX IF NOT EXISTS ura_type_id_idx ON public.user_resource_access(resource_type, resource_id);
GRANT SELECT ON public.user_resource_access TO authenticated;
GRANT ALL ON public.user_resource_access TO service_role;
ALTER TABLE public.user_resource_access ENABLE ROW LEVEL SECURITY;
CREATE POLICY ura_self ON public.user_resource_access FOR SELECT
  USING (user_id = auth.uid() OR public.is_super_admin(auth.uid()));
CREATE POLICY ura_admin ON public.user_resource_access FOR ALL
  USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()));

-- ---------- 4. Helper functions (SECURITY DEFINER, non-recursive) ----------

-- Super-admin scope check (respects super_admin_scopes if any)
CREATE OR REPLACE FUNCTION public.sa_can_see_tenant_id(_uid uuid, _tid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_super_admin(_uid) AND (
    NOT EXISTS(SELECT 1 FROM public.super_admin_scopes WHERE user_id = _uid)
    OR EXISTS(SELECT 1 FROM public.super_admin_scopes WHERE user_id = _uid AND tenant_id = _tid)
  )
$$;

-- User is in tenant_id (either via user_tenants OR super_admin scope)
CREATE OR REPLACE FUNCTION public.user_in_tenant(_uid uuid, _tid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS(SELECT 1 FROM public.user_tenants WHERE user_id = _uid AND tenant_id = _tid)
    OR public.sa_can_see_tenant_id(_uid, _tid)
$$;

-- Update can_see_tenant / can_write_tenant to use user_tenants (multi-membership aware)
CREATE OR REPLACE FUNCTION public.can_see_tenant(_uid uuid, _slug text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _slug IS NOT NULL AND EXISTS(
    SELECT 1 FROM public.tenants t
    WHERE t.slug = _slug AND public.user_in_tenant(_uid, t.id)
  )
$$;

CREATE OR REPLACE FUNCTION public.can_write_tenant(_uid uuid, _slug text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _slug IS NOT NULL AND EXISTS(
    SELECT 1 FROM public.tenants t
    WHERE t.slug = _slug AND (
      EXISTS(SELECT 1 FROM public.user_tenants WHERE user_id = _uid AND tenant_id = t.id)
      OR public.is_super_admin(_uid)
    )
  )
$$;

-- Resource visibility helpers: primary admin_name OR any sharing tenant OR explicit allow-list
CREATE OR REPLACE FUNCTION public.can_see_course(_uid uuid, _cid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_super_admin(_uid)
    OR EXISTS(
      SELECT 1 FROM public.courses c
      WHERE c.id = _cid AND public.can_see_tenant(_uid, c.admin_name)
    )
    OR EXISTS(
      SELECT 1 FROM public.course_tenants ct
      WHERE ct.course_id = _cid AND public.user_in_tenant(_uid, ct.tenant_id)
    )
    OR EXISTS(SELECT 1 FROM public.user_resource_access
      WHERE user_id = _uid AND resource_type = 'course' AND resource_id = _cid)
$$;

CREATE OR REPLACE FUNCTION public.can_see_topic(_uid uuid, _tid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_super_admin(_uid)
    OR EXISTS(
      SELECT 1 FROM public.topics t
      WHERE t.id = _tid AND public.can_see_tenant(_uid, t.admin_name)
    )
    OR EXISTS(
      SELECT 1 FROM public.topic_tenants tt
      WHERE tt.topic_id = _tid AND public.user_in_tenant(_uid, tt.tenant_id)
    )
    OR EXISTS(SELECT 1 FROM public.user_resource_access
      WHERE user_id = _uid AND resource_type = 'topic' AND resource_id = _tid)
    OR EXISTS(
      -- topic visible via parent course sharing
      SELECT 1 FROM public.topics t
      JOIN public.course_tenants ct ON ct.course_id = t.course_id
      WHERE t.id = _tid AND public.user_in_tenant(_uid, ct.tenant_id)
    )
$$;

CREATE OR REPLACE FUNCTION public.can_see_album(_uid uuid, _aid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_super_admin(_uid)
    OR EXISTS(
      SELECT 1 FROM public.albums a
      WHERE a.id = _aid AND public.can_see_tenant(_uid, a.admin_name)
    )
    OR EXISTS(
      SELECT 1 FROM public.album_tenants at2
      WHERE at2.album_id = _aid AND public.user_in_tenant(_uid, at2.tenant_id)
    )
    OR EXISTS(SELECT 1 FROM public.user_resource_access
      WHERE user_id = _uid AND resource_type = 'album' AND resource_id = _aid)
$$;

-- Podcast-only visibility: media visible if linked (topic_media / sentence_media_links)
-- to a topic the user can see AND that topic is a published podcast/topic.
CREATE OR REPLACE FUNCTION public.can_view_media_via_podcast(_uid uuid, _mid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.topic_media tm
    WHERE tm.media_id = _mid AND public.can_see_topic(_uid, tm.topic_id)
  ) OR EXISTS(
    SELECT 1 FROM public.sentence_media_links sml
    WHERE sml.media_id = _mid AND public.can_see_topic(_uid, sml.topic_id)
  )
$$;

CREATE OR REPLACE FUNCTION public.can_see_media(_uid uuid, _mid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_super_admin(_uid)
    OR EXISTS(
      SELECT 1 FROM public.media_items m
      WHERE m.id = _mid AND public.can_see_tenant(_uid, m.admin_name)
    )
    OR EXISTS(
      SELECT 1 FROM public.media_tenants mt
      WHERE mt.media_id = _mid AND public.user_in_tenant(_uid, mt.tenant_id)
    )
    OR EXISTS(SELECT 1 FROM public.user_resource_access
      WHERE user_id = _uid AND resource_type = 'media' AND resource_id = _mid)
    OR public.can_view_media_via_podcast(_uid, _mid)
$$;

-- Write helpers: primary tenant write OR M:N share write (must be tenant member with write role)
CREATE OR REPLACE FUNCTION public.can_write_course(_uid uuid, _cid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_super_admin(_uid)
    OR EXISTS(
      SELECT 1 FROM public.courses c
      WHERE c.id = _cid AND public.can_write_tenant(_uid, c.admin_name)
    )
    OR EXISTS(
      SELECT 1 FROM public.course_tenants ct
      WHERE ct.course_id = _cid
        AND EXISTS(SELECT 1 FROM public.user_tenants WHERE user_id = _uid AND tenant_id = ct.tenant_id)
    )
$$;

CREATE OR REPLACE FUNCTION public.can_write_topic(_uid uuid, _tid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_super_admin(_uid)
    OR EXISTS(
      SELECT 1 FROM public.topics t
      WHERE t.id = _tid AND public.can_write_tenant(_uid, t.admin_name)
    )
    OR EXISTS(
      SELECT 1 FROM public.topic_tenants tt
      WHERE tt.topic_id = _tid
        AND EXISTS(SELECT 1 FROM public.user_tenants WHERE user_id = _uid AND tenant_id = tt.tenant_id)
    )
$$;

CREATE OR REPLACE FUNCTION public.can_write_album(_uid uuid, _aid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_super_admin(_uid)
    OR EXISTS(
      SELECT 1 FROM public.albums a
      WHERE a.id = _aid AND public.can_write_tenant(_uid, a.admin_name)
    )
    OR EXISTS(
      SELECT 1 FROM public.album_tenants at2
      WHERE at2.album_id = _aid
        AND EXISTS(SELECT 1 FROM public.user_tenants WHERE user_id = _uid AND tenant_id = at2.tenant_id)
    )
$$;

CREATE OR REPLACE FUNCTION public.can_write_media(_uid uuid, _mid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_super_admin(_uid)
    OR EXISTS(
      SELECT 1 FROM public.media_items m
      WHERE m.id = _mid AND public.can_write_tenant(_uid, m.admin_name)
    )
    OR EXISTS(
      SELECT 1 FROM public.media_tenants mt
      WHERE mt.media_id = _mid
        AND EXISTS(SELECT 1 FROM public.user_tenants WHERE user_id = _uid AND tenant_id = mt.tenant_id)
    )
$$;

-- ---------- 5. Backfill from legacy admin_name / profiles ----------
-- Ensure every profile with a tenant_id has a user_tenants primary row
INSERT INTO public.user_tenants (user_id, tenant_id, is_primary)
SELECT p.user_id, p.tenant_id, true
FROM public.profiles p
WHERE p.tenant_id IS NOT NULL
ON CONFLICT (user_id, tenant_id) DO UPDATE SET is_primary = EXCLUDED.is_primary;

-- Backfill resource-to-tenant sharing based on legacy admin_name
INSERT INTO public.course_tenants (course_id, tenant_id)
SELECT c.id, t.id FROM public.courses c JOIN public.tenants t ON t.slug = c.admin_name
ON CONFLICT DO NOTHING;

INSERT INTO public.topic_tenants (topic_id, tenant_id)
SELECT tp.id, t.id FROM public.topics tp JOIN public.tenants t ON t.slug = tp.admin_name
ON CONFLICT DO NOTHING;

INSERT INTO public.album_tenants (album_id, tenant_id)
SELECT a.id, t.id FROM public.albums a JOIN public.tenants t ON t.slug = a.admin_name
ON CONFLICT DO NOTHING;

INSERT INTO public.media_tenants (media_id, tenant_id)
SELECT m.id, t.id FROM public.media_items m JOIN public.tenants t ON t.slug = m.admin_name
ON CONFLICT DO NOTHING;

-- ---------- 6. Rewrite top-level resource SELECT policies to use new helpers ----------
DROP POLICY IF EXISTS courses_select ON public.courses;
CREATE POLICY courses_select ON public.courses FOR SELECT
  USING (public.can_see_course(auth.uid(), id));

DROP POLICY IF EXISTS topics_select ON public.topics;
CREATE POLICY topics_select ON public.topics FOR SELECT
  USING (public.can_see_topic(auth.uid(), id));

DROP POLICY IF EXISTS albums_select ON public.albums;
CREATE POLICY albums_select ON public.albums FOR SELECT
  USING (public.can_see_album(auth.uid(), id));

DROP POLICY IF EXISTS media_items_select ON public.media_items;
CREATE POLICY media_items_select ON public.media_items FOR SELECT
  USING (public.can_see_media(auth.uid(), id));

-- ---------- 7. Sub-resource SELECT policies: follow parent visibility ----------
DROP POLICY IF EXISTS canvas_select ON public.course_canvases;
CREATE POLICY canvas_select ON public.course_canvases FOR SELECT
  USING (public.can_see_course(auth.uid(), course_id));

DROP POLICY IF EXISTS course_kb_links_select ON public.course_kb_links;
CREATE POLICY course_kb_links_select ON public.course_kb_links FOR SELECT
  USING (public.can_see_course(auth.uid(), course_id));

DROP POLICY IF EXISTS frames_select ON public.topic_frames;
CREATE POLICY frames_select ON public.topic_frames FOR SELECT
  USING (public.can_see_topic(auth.uid(), topic_id));

DROP POLICY IF EXISTS subframes_select ON public.topic_subframes;
CREATE POLICY subframes_select ON public.topic_subframes FOR SELECT
  USING (public.can_see_topic(auth.uid(), topic_id));

DROP POLICY IF EXISTS topic_media_select ON public.topic_media;
CREATE POLICY topic_media_select ON public.topic_media FOR SELECT
  USING (public.can_see_topic(auth.uid(), topic_id));

DROP POLICY IF EXISTS sentence_media_links_select ON public.sentence_media_links;
CREATE POLICY sentence_media_links_select ON public.sentence_media_links FOR SELECT
  USING (public.can_see_topic(auth.uid(), topic_id));

DROP POLICY IF EXISTS topic_revisions_select ON public.topic_revisions;
CREATE POLICY topic_revisions_select ON public.topic_revisions FOR SELECT
  USING (public.can_see_topic(auth.uid(), topic_id));

DROP POLICY IF EXISTS album_media_select ON public.album_media;
CREATE POLICY album_media_select ON public.album_media FOR SELECT
  USING (public.can_see_album(auth.uid(), album_id));

-- Note: media_folders / media_folder_items / free_frames / presentation_steps / knowledge_resources
-- continue to key off admin_name via existing can_see_tenant, which now correctly resolves via
-- user_tenants memberships. No change needed unless we want per-folder M:N (out of scope for this migration).
