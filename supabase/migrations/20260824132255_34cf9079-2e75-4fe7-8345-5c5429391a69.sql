REVOKE EXECUTE ON FUNCTION public.can_write_course(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_write_topic(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_write_media(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_write_album(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_write_tenant(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.current_tenant_slug(uuid) FROM anon;