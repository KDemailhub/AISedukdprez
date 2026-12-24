REVOKE EXECUTE ON FUNCTION public.has_role_in(uuid, app_role, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.can_author_in(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.can_media_in(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role_in(uuid, app_role, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_author_in(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_media_in(uuid, text) TO authenticated, service_role;