-- Restore EXECUTE on RLS helper functions to authenticated.
-- RLS policies invoke these as the calling role; without EXECUTE every query fails with 42501.
GRANT EXECUTE ON FUNCTION public.has_role(uuid, app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_super_admin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_tenant_slug(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_see_tenant(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_write_tenant(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_of_topic(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_of_folder(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_of_album(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_of_media(uuid) TO authenticated;