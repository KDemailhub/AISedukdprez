DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
  END LOOP;
END $$;

-- Permission helpers used inside RLS policies must stay callable by signed-in users.
GRANT EXECUTE ON FUNCTION public.has_role(uuid, app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_super_admin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.user_in_tenant(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sa_can_see_tenant_id(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_see_tenant(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_write_tenant(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_see_album(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_write_album(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_see_course(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_write_course(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_see_media(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_write_media(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_see_topic(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_write_topic(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_media_via_podcast(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_tenant_slug(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_of_album(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_of_folder(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_of_media(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_of_topic(uuid) TO authenticated;