
-- Phase 3: auto-link resources to their tenant on INSERT so that new
-- media/courses/topics/albums immediately satisfy can_see_* RLS helpers
-- via the M:N junction tables (media_tenants, course_tenants, ...).
--
-- Every table stores `admin_name` (== tenants.slug). Trigger resolves that
-- to a tenant_id and upserts the junction row. Idempotent.

CREATE OR REPLACE FUNCTION public.auto_link_to_tenant()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id uuid;
  v_slug text;
BEGIN
  v_slug := NEW.admin_name;
  IF v_slug IS NULL OR v_slug = '' THEN
    RETURN NEW;
  END IF;

  SELECT id INTO v_tenant_id FROM public.tenants WHERE slug = v_slug LIMIT 1;
  IF v_tenant_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'media_items' THEN
    INSERT INTO public.media_tenants (media_id, tenant_id)
    VALUES (NEW.id, v_tenant_id)
    ON CONFLICT DO NOTHING;
  ELSIF TG_TABLE_NAME = 'courses' THEN
    INSERT INTO public.course_tenants (course_id, tenant_id)
    VALUES (NEW.id, v_tenant_id)
    ON CONFLICT DO NOTHING;
  ELSIF TG_TABLE_NAME = 'topics' THEN
    INSERT INTO public.topic_tenants (topic_id, tenant_id)
    VALUES (NEW.id, v_tenant_id)
    ON CONFLICT DO NOTHING;
  ELSIF TG_TABLE_NAME = 'albums' THEN
    INSERT INTO public.album_tenants (album_id, tenant_id)
    VALUES (NEW.id, v_tenant_id)
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS media_items_auto_link_tenant ON public.media_items;
CREATE TRIGGER media_items_auto_link_tenant
  AFTER INSERT ON public.media_items
  FOR EACH ROW EXECUTE FUNCTION public.auto_link_to_tenant();

DROP TRIGGER IF EXISTS courses_auto_link_tenant ON public.courses;
CREATE TRIGGER courses_auto_link_tenant
  AFTER INSERT ON public.courses
  FOR EACH ROW EXECUTE FUNCTION public.auto_link_to_tenant();

DROP TRIGGER IF EXISTS topics_auto_link_tenant ON public.topics;
CREATE TRIGGER topics_auto_link_tenant
  AFTER INSERT ON public.topics
  FOR EACH ROW EXECUTE FUNCTION public.auto_link_to_tenant();

DROP TRIGGER IF EXISTS albums_auto_link_tenant ON public.albums;
CREATE TRIGGER albums_auto_link_tenant
  AFTER INSERT ON public.albums
  FOR EACH ROW EXECUTE FUNCTION public.auto_link_to_tenant();

-- Backfill: any existing rows whose admin_name maps to a tenant but which
-- have no junction row yet get one now, so already-uploaded-but-invisible
-- media becomes visible after this migration runs.
INSERT INTO public.media_tenants (media_id, tenant_id)
SELECT m.id, t.id FROM public.media_items m
JOIN public.tenants t ON t.slug = m.admin_name
WHERE NOT EXISTS (SELECT 1 FROM public.media_tenants x WHERE x.media_id = m.id AND x.tenant_id = t.id);

INSERT INTO public.course_tenants (course_id, tenant_id)
SELECT c.id, t.id FROM public.courses c
JOIN public.tenants t ON t.slug = c.admin_name
WHERE NOT EXISTS (SELECT 1 FROM public.course_tenants x WHERE x.course_id = c.id AND x.tenant_id = t.id);

INSERT INTO public.topic_tenants (topic_id, tenant_id)
SELECT tp.id, t.id FROM public.topics tp
JOIN public.tenants t ON t.slug = tp.admin_name
WHERE NOT EXISTS (SELECT 1 FROM public.topic_tenants x WHERE x.topic_id = tp.id AND x.tenant_id = t.id);

INSERT INTO public.album_tenants (album_id, tenant_id)
SELECT a.id, t.id FROM public.albums a
JOIN public.tenants t ON t.slug = a.admin_name
WHERE NOT EXISTS (SELECT 1 FROM public.album_tenants x WHERE x.album_id = a.id AND x.tenant_id = t.id);
