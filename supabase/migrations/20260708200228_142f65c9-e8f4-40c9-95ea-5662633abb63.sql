
-- 1. Revoke EXECUTE from anon on all SECURITY DEFINER helpers in public.
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, app_role) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_super_admin(uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.can_see_tenant(uuid, text) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.can_write_tenant(uuid, text) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.current_tenant_slug(uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.tenant_of_album(uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.tenant_of_folder(uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.tenant_of_media(uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.tenant_of_topic(uuid) FROM anon, PUBLIC;

-- 2. Trigger-only / service-only definers: also revoke from authenticated.
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.trim_topic_revisions() FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.check_and_increment_ai_usage(uuid) FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.check_rate_limit(uuid, text, integer) FROM anon, authenticated, PUBLIC;

-- 3. Tenant-scoped SELECT policy for media bucket (mirrors existing insert/update/delete).
DROP POLICY IF EXISTS media_select_tenant_scoped ON storage.objects;
CREATE POLICY media_select_tenant_scoped
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'media'
  AND (
    public.is_super_admin(auth.uid())
    OR (storage.foldername(name))[1] = public.current_tenant_slug(auth.uid())
  )
);
