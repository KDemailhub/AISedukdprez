CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant_id uuid;
  v_is_bootstrap boolean := false;
  v_existing_super int;
BEGIN
  IF lower(NEW.email) = 'inkd@kdx.8shield.net' THEN
    SELECT count(*) INTO v_existing_super FROM public.user_roles WHERE role = 'super_admin';
    IF v_existing_super = 0 THEN
      v_is_bootstrap := true;
    END IF;
  END IF;

  IF v_is_bootstrap THEN
    SELECT id INTO v_tenant_id FROM public.tenants WHERE slug = 'kdx' LIMIT 1;
  END IF;

  INSERT INTO public.profiles (user_id, email, tenant_id, display_name)
  VALUES (NEW.id, NEW.email, v_tenant_id, COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email,'@',1)))
  ON CONFLICT (user_id) DO NOTHING;

  IF v_is_bootstrap THEN
    INSERT INTO public.user_roles (user_id, role, tenant_id) VALUES
      (NEW.id, 'super_admin', v_tenant_id),
      (NEW.id, 'editor', v_tenant_id),
      (NEW.id, 'media', v_tenant_id),
      (NEW.id, 'uploader', v_tenant_id),
      (NEW.id, 'presenter', v_tenant_id),
      (NEW.id, 'podcast', v_tenant_id)
    ON CONFLICT DO NOTHING;
    INSERT INTO public.user_tenants (user_id, tenant_id, is_primary)
    VALUES (NEW.id, v_tenant_id, true)
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'handle_new_user failed for %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

INSERT INTO public.profiles (user_id, email, display_name)
SELECT u.id, u.email, COALESCE(u.raw_user_meta_data->>'display_name', split_part(u.email,'@',1))
FROM auth.users u
LEFT JOIN public.profiles p ON p.user_id = u.id
WHERE p.user_id IS NULL
ON CONFLICT (user_id) DO NOTHING;