
-- Create user_licenses table for server-side user management
CREATE TABLE public.user_licenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text UNIQUE NOT NULL,
  password_hash text NOT NULL,
  roles text[] NOT NULL DEFAULT '{}',
  admin_name text,
  default_admin_name text,
  admin_display_name text,
  is_super_admin boolean DEFAULT false,
  viewable_admins text[],
  ai_credits_limit integer,
  allowed_course_ids text[],
  allowed_topic_ids text[],
  allowed_course_names text[],
  allowed_topic_names text[],
  expires_at timestamptz NOT NULL,
  created_by text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.user_licenses ENABLE ROW LEVEL SECURITY;

-- No direct SELECT access - all access goes through edge functions using service role
CREATE POLICY "No direct access to user_licenses"
  ON public.user_licenses FOR SELECT
  USING (false);

CREATE POLICY "No direct insert to user_licenses"
  ON public.user_licenses FOR INSERT
  WITH CHECK (false);

CREATE POLICY "No direct update to user_licenses"
  ON public.user_licenses FOR UPDATE
  USING (false);

CREATE POLICY "No direct delete to user_licenses"
  ON public.user_licenses FOR DELETE
  USING (false);

-- Trigger for updated_at
CREATE TRIGGER update_user_licenses_updated_at
  BEFORE UPDATE ON public.user_licenses
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();
