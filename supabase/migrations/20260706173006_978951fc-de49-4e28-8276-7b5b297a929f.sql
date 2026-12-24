INSERT INTO public.tenants (id, slug, display_name, created_at, updated_at)
VALUES (gen_random_uuid(), 'kdx', 'KDX', now(), now());

INSERT INTO public.profiles (user_id, email, display_name, tenant_id, created_at, updated_at)
VALUES ('0cd78939-ae90-4785-a0b4-b440d3447efc', 'inkd@kdx.8shield.net', 'Super Admin',
  (SELECT id FROM public.tenants WHERE slug = 'kdx' LIMIT 1), now(), now());

INSERT INTO public.user_roles (user_id, role, tenant_id, created_at)
VALUES ('0cd78939-ae90-4785-a0b4-b440d3447efc', 'super_admin',
  (SELECT id FROM public.tenants WHERE slug = 'kdx' LIMIT 1), now());