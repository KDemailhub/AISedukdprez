
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.is_super_admin(uuid) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.current_tenant_slug(uuid) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.can_see_tenant(uuid, text) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.can_write_tenant(uuid, text) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.tenant_of_topic(uuid) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.tenant_of_media(uuid) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.tenant_of_album(uuid) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.tenant_of_folder(uuid) FROM anon, public;

GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_super_admin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_tenant_slug(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_see_tenant(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_write_tenant(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_of_topic(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_of_media(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_of_album(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_of_folder(uuid) TO authenticated;
