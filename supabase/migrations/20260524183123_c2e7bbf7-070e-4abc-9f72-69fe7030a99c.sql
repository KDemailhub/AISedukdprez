
-- Revoke EXECUTE from anon on internal security-definer helpers (linter WARN cleanup)
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, app_role) FROM anon;
REVOKE EXECUTE ON FUNCTION public.is_super_admin(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.current_tenant_slug(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_write_tenant(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_see_tenant(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.tenant_of_topic(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.tenant_of_folder(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.tenant_of_album(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.tenant_of_media(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.check_and_increment_ai_usage(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.check_rate_limit(uuid, text, integer) FROM anon;

-- Client error logging table for global ErrorBoundary
CREATE TABLE IF NOT EXISTS public.client_errors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  user_email text,
  tenant_slug text,
  message text NOT NULL,
  stack text,
  url text,
  user_agent text,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);
ALTER TABLE public.client_errors ENABLE ROW LEVEL SECURITY;

CREATE POLICY "client_errors_insert_authed"
ON public.client_errors FOR INSERT TO authenticated
WITH CHECK (user_id IS NULL OR user_id = auth.uid());

CREATE POLICY "client_errors_super_select"
ON public.client_errors FOR SELECT TO authenticated
USING (public.is_super_admin(auth.uid()));

CREATE INDEX IF NOT EXISTS client_errors_created_idx
  ON public.client_errors(created_at DESC);
