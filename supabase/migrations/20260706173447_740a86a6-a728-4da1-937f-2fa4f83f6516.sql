CREATE OR REPLACE FUNCTION public.has_role(_uid uuid, _role app_role)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS(
    SELECT 1 FROM public.user_roles
    WHERE user_id = _uid
      AND (role = _role OR role = 'super_admin')
  )
$function$;