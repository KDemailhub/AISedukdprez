-- Keep the hardening: the visibility helpers stay closed to anonymous callers.
-- The lapsed-session symptom is handled in the app instead, by refreshing the
-- session and asking the person to sign in again.
REVOKE EXECUTE ON FUNCTION public.is_super_admin(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.user_in_tenant(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.sa_can_see_tenant_id(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_see_tenant(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_see_course(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_see_topic(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_see_album(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_see_media(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_view_media_via_podcast(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.current_tenant_slug(uuid) FROM anon;