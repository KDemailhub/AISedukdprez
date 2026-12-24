-- Restore anonymous EXECUTE on the read-only visibility helpers.
-- A lapsed/expired session becomes an anonymous request; without EXECUTE these
-- helpers raise 42501 and ordinary page loads fail instead of quietly showing
-- nothing. The helpers take a user id and return false for a null caller, so
-- granting EXECUTE does not expose any data.
GRANT EXECUTE ON FUNCTION public.is_super_admin(uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.user_in_tenant(uuid, uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.sa_can_see_tenant_id(uuid, uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.can_see_tenant(uuid, text) TO anon;
GRANT EXECUTE ON FUNCTION public.can_see_course(uuid, uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.can_see_topic(uuid, uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.can_see_album(uuid, uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.can_see_media(uuid, uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.can_view_media_via_podcast(uuid, uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.current_tenant_slug(uuid) TO anon;

-- A member of more than one workspace could only read their primary workspace
-- row, so the app treated every secondary workspace as read-only. Membership is
-- the same rule the write checks already use.
DROP POLICY IF EXISTS "tenants_select" ON public.tenants;
CREATE POLICY "tenants_select" ON public.tenants FOR SELECT TO authenticated
  USING (
    public.is_super_admin(auth.uid())
    OR slug = public.current_tenant_slug(auth.uid())
    OR EXISTS (SELECT 1 FROM public.user_tenants ut WHERE ut.tenant_id = tenants.id AND ut.user_id = auth.uid())
  );