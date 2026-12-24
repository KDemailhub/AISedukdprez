-- Dedicated tenant-stamp trigger for knowledge_resources.
--
-- The existing auto_link_to_tenant() cannot be reused here: it branches on
-- TG_TABLE_NAME and, for each known table, inserts into a *_tenants junction
-- table. There is no knowledge_resource_tenants table, and the function never
-- sets NEW.admin_name — it only reads it. So it would be a no-op on this table.
--
-- This trigger only fills admin_name when the caller omitted it, using the same
-- helper the rest of the app uses to resolve the signed-in user's tenant slug.
CREATE OR REPLACE FUNCTION public.set_admin_name_from_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.admin_name IS NULL OR NEW.admin_name = '' THEN
    NEW.admin_name := public.current_tenant_slug(auth.uid());
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_knowledge_resources_admin_name ON public.knowledge_resources;
CREATE TRIGGER trg_knowledge_resources_admin_name
BEFORE INSERT ON public.knowledge_resources
FOR EACH ROW EXECUTE FUNCTION public.set_admin_name_from_profile();