
-- 1. Default tenant
INSERT INTO public.tenants (slug, display_name)
VALUES ('inkd', 'inKD')
ON CONFLICT (slug) DO NOTHING;

-- 2. Updated handle_new_user: insert profile + bootstrap super-admin
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id uuid;
  v_is_bootstrap boolean := false;
  v_existing_super int;
BEGIN
  -- Decide whether this user is the bootstrap super-admin.
  IF lower(NEW.email) = 'inkd@kdx.8shield.net' THEN
    SELECT count(*) INTO v_existing_super FROM public.user_roles WHERE role = 'super_admin';
    IF v_existing_super = 0 THEN
      v_is_bootstrap := true;
    END IF;
  END IF;

  IF v_is_bootstrap THEN
    SELECT id INTO v_tenant_id FROM public.tenants WHERE slug = 'inkd' LIMIT 1;
  END IF;

  INSERT INTO public.profiles (user_id, email, tenant_id, display_name)
  VALUES (NEW.id, NEW.email, v_tenant_id, COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email,'@',1)));

  IF v_is_bootstrap THEN
    INSERT INTO public.user_roles (user_id, role, tenant_id) VALUES (NEW.id, 'super_admin', v_tenant_id);
    -- Grant all functional roles too so the bootstrap account can do anything
    INSERT INTO public.user_roles (user_id, role, tenant_id) VALUES
      (NEW.id, 'editor', v_tenant_id),
      (NEW.id, 'media', v_tenant_id),
      (NEW.id, 'uploader', v_tenant_id),
      (NEW.id, 'presenter', v_tenant_id),
      (NEW.id, 'podcast', v_tenant_id);
  END IF;

  RETURN NEW;
END;
$$;

-- 3. Trigger
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
