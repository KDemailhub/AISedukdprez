-- 1. Workspace-aware role check (has_role stays untouched: super-admin fallback preserved)
CREATE OR REPLACE FUNCTION public.has_role_in(_uid uuid, _role app_role, _slug text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT public.is_super_admin(_uid)
    OR (_slug IS NOT NULL AND EXISTS(
      SELECT 1
      FROM public.user_roles ur
      LEFT JOIN public.tenants t ON t.id = ur.tenant_id
      WHERE ur.user_id = _uid
        AND ur.role = _role
        AND (ur.tenant_id IS NULL OR t.slug = _slug)
    ))
$function$;

COMMENT ON FUNCTION public.has_role_in(uuid, app_role, text) IS
  'Workspace-scoped role check. Super admins always pass; a role row with no tenant_id is treated as global (legacy/bootstrap rows).';

REVOKE EXECUTE ON FUNCTION public.has_role_in(uuid, app_role, text) FROM anon;

-- Convenience: authoring / media role bundles used by the policies below
CREATE OR REPLACE FUNCTION public.can_author_in(_uid uuid, _slug text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$ SELECT public.has_role_in(_uid, 'editor'::app_role, _slug) $function$;

CREATE OR REPLACE FUNCTION public.can_media_in(_uid uuid, _slug text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT public.has_role_in(_uid, 'media'::app_role, _slug)
      OR public.has_role_in(_uid, 'uploader'::app_role, _slug)
      OR public.has_role_in(_uid, 'editor'::app_role, _slug)
$function$;

REVOKE EXECUTE ON FUNCTION public.can_author_in(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_media_in(uuid, text) FROM anon;

-- 2. Role conjuncts on the nine write policies -------------------------------

-- topic_frames
DROP POLICY IF EXISTS "frames_insert" ON public.topic_frames;
DROP POLICY IF EXISTS "frames_update" ON public.topic_frames;
DROP POLICY IF EXISTS "frames_delete" ON public.topic_frames;
CREATE POLICY "frames_insert" ON public.topic_frames FOR INSERT TO authenticated
  WITH CHECK (can_write_tenant(auth.uid(), admin_name) AND can_author_in(auth.uid(), admin_name));
CREATE POLICY "frames_update" ON public.topic_frames FOR UPDATE TO authenticated
  USING (can_write_tenant(auth.uid(), admin_name) AND can_author_in(auth.uid(), admin_name))
  WITH CHECK (can_write_tenant(auth.uid(), admin_name) AND can_author_in(auth.uid(), admin_name));
CREATE POLICY "frames_delete" ON public.topic_frames FOR DELETE TO authenticated
  USING (can_write_tenant(auth.uid(), admin_name) AND can_author_in(auth.uid(), admin_name));

-- presentation_steps
DROP POLICY IF EXISTS "presentation_steps tenant write" ON public.presentation_steps;
CREATE POLICY "presentation_steps tenant write" ON public.presentation_steps FOR ALL TO authenticated
  USING (can_write_tenant(auth.uid(), admin_name) AND can_author_in(auth.uid(), admin_name))
  WITH CHECK (can_write_tenant(auth.uid(), admin_name) AND can_author_in(auth.uid(), admin_name));

-- free_frames
DROP POLICY IF EXISTS "free_frames tenant write" ON public.free_frames;
CREATE POLICY "free_frames tenant write" ON public.free_frames FOR ALL TO authenticated
  USING (can_write_tenant(auth.uid(), admin_name) AND can_author_in(auth.uid(), admin_name))
  WITH CHECK (can_write_tenant(auth.uid(), admin_name) AND can_author_in(auth.uid(), admin_name));

-- course_canvases
DROP POLICY IF EXISTS "canvas_insert" ON public.course_canvases;
DROP POLICY IF EXISTS "canvas_update" ON public.course_canvases;
DROP POLICY IF EXISTS "canvas_delete" ON public.course_canvases;
CREATE POLICY "canvas_insert" ON public.course_canvases FOR INSERT TO authenticated
  WITH CHECK (can_write_tenant(auth.uid(), admin_name) AND can_author_in(auth.uid(), admin_name));
CREATE POLICY "canvas_update" ON public.course_canvases FOR UPDATE TO authenticated
  USING (can_write_tenant(auth.uid(), admin_name) AND can_author_in(auth.uid(), admin_name))
  WITH CHECK (can_write_tenant(auth.uid(), admin_name) AND can_author_in(auth.uid(), admin_name));
CREATE POLICY "canvas_delete" ON public.course_canvases FOR DELETE TO authenticated
  USING (can_write_tenant(auth.uid(), admin_name) AND can_author_in(auth.uid(), admin_name));

-- topic_media
DROP POLICY IF EXISTS "topic_media_write" ON public.topic_media;
CREATE POLICY "topic_media_write" ON public.topic_media FOR ALL TO authenticated
  USING (can_write_tenant(auth.uid(), tenant_of_topic(topic_id)) AND can_media_in(auth.uid(), tenant_of_topic(topic_id)))
  WITH CHECK (can_write_tenant(auth.uid(), tenant_of_topic(topic_id)) AND can_media_in(auth.uid(), tenant_of_topic(topic_id)));

-- media_folders
DROP POLICY IF EXISTS "media_folders_write" ON public.media_folders;
CREATE POLICY "media_folders_write" ON public.media_folders FOR ALL TO authenticated
  USING (can_write_tenant(auth.uid(), admin_name) AND can_media_in(auth.uid(), admin_name))
  WITH CHECK (can_write_tenant(auth.uid(), admin_name) AND can_media_in(auth.uid(), admin_name));

-- media_tags
DROP POLICY IF EXISTS "media_tags_write" ON public.media_tags;
CREATE POLICY "media_tags_write" ON public.media_tags FOR ALL TO authenticated
  USING (can_write_tenant(auth.uid(), tenant_of_media(media_id)) AND can_media_in(auth.uid(), tenant_of_media(media_id)))
  WITH CHECK (can_write_tenant(auth.uid(), tenant_of_media(media_id)) AND can_media_in(auth.uid(), tenant_of_media(media_id)));

-- sentence_media_links
DROP POLICY IF EXISTS "sentence_media_links_write" ON public.sentence_media_links;
CREATE POLICY "sentence_media_links_write" ON public.sentence_media_links FOR ALL TO authenticated
  USING (can_write_tenant(auth.uid(), tenant_of_topic(topic_id)) AND can_media_in(auth.uid(), tenant_of_topic(topic_id)))
  WITH CHECK (can_write_tenant(auth.uid(), tenant_of_topic(topic_id)) AND can_media_in(auth.uid(), tenant_of_topic(topic_id)));

-- album_media
DROP POLICY IF EXISTS "album_media_write" ON public.album_media;
CREATE POLICY "album_media_write" ON public.album_media FOR ALL TO authenticated
  USING (can_write_tenant(auth.uid(), tenant_of_album(album_id)) AND can_media_in(auth.uid(), tenant_of_album(album_id)))
  WITH CHECK (can_write_tenant(auth.uid(), tenant_of_album(album_id)) AND can_media_in(auth.uid(), tenant_of_album(album_id)));

-- 3. Dormant helpers: record intent
COMMENT ON FUNCTION public.can_write_course(uuid, uuid) IS 'DORMANT: not referenced by any policy. Reserved for per-share co-authoring; cross-tenant sharing is read-only today.';
COMMENT ON FUNCTION public.can_write_topic(uuid, uuid) IS 'DORMANT: not referenced by any policy. Reserved for per-share co-authoring; cross-tenant sharing is read-only today.';
COMMENT ON FUNCTION public.can_write_album(uuid, uuid) IS 'DORMANT: not referenced by any policy. Reserved for per-share co-authoring; cross-tenant sharing is read-only today.';
COMMENT ON FUNCTION public.can_write_media(uuid, uuid) IS 'DORMANT: not referenced by any policy. Reserved for per-share co-authoring; cross-tenant sharing is read-only today.';

-- 4. Revoke anonymous EXECUTE on the helper functions
REVOKE EXECUTE ON FUNCTION public.can_see_album(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_see_course(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_see_media(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_see_tenant(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_see_topic(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_view_media_via_podcast(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, app_role) FROM anon;
REVOKE EXECUTE ON FUNCTION public.is_super_admin(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.sa_can_see_tenant_id(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.tenant_of_album(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.tenant_of_folder(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.tenant_of_media(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.tenant_of_topic(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.user_in_tenant(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_write_tenant(uuid, text) FROM anon;