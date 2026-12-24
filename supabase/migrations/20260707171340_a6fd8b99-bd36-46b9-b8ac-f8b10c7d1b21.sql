
-- =========================================================
-- watermark_settings: per-tenant branded overlay controls
-- =========================================================
CREATE TABLE public.watermark_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  opacity numeric NOT NULL DEFAULT 0.18 CHECK (opacity >= 0 AND opacity <= 1),
  size_pct numeric NOT NULL DEFAULT 6 CHECK (size_pct >= 1 AND size_pct <= 25),
  speed_pct numeric NOT NULL DEFAULT 60 CHECK (speed_pct >= 5 AND speed_pct <= 400),
  pattern text NOT NULL DEFAULT 'drift' CHECK (pattern IN ('drift','bounce','random-jump','orbit')),
  caption_text text NOT NULL DEFAULT 'inKD by Dr. Kartik Dholakia',
  enabled_new boolean NOT NULL DEFAULT true,
  enabled_existing boolean NOT NULL DEFAULT true,
  applied_from timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id)
);

GRANT SELECT ON public.watermark_settings TO authenticated;
GRANT ALL ON public.watermark_settings TO service_role;

ALTER TABLE public.watermark_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Tenant members can read their watermark settings"
  ON public.watermark_settings FOR SELECT TO authenticated
  USING (public.can_see_tenant(auth.uid(), (SELECT slug FROM public.tenants WHERE id = tenant_id)));

CREATE POLICY "Super admins manage watermark settings"
  ON public.watermark_settings FOR ALL TO authenticated
  USING (public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_super_admin(auth.uid()));

CREATE TRIGGER trg_watermark_settings_updated
  BEFORE UPDATE ON public.watermark_settings
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- =========================================================
-- access_requests: public sign-up requests with email OTP
-- =========================================================
CREATE TABLE public.access_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name text NOT NULL,
  last_name text NOT NULL,
  designation text,
  address text,
  pin_code text,
  mobile text,
  email text NOT NULL,
  otp_hash text,
  otp_expires_at timestamptz,
  otp_attempts int NOT NULL DEFAULT 0,
  verified_at timestamptz,
  status text NOT NULL DEFAULT 'pending_otp'
    CHECK (status IN ('pending_otp','pending_review','approved','denied','expired')),
  reviewer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewer_notes text,
  reviewed_at timestamptz,
  requester_ip text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_access_requests_status ON public.access_requests(status);
CREATE INDEX idx_access_requests_email ON public.access_requests(lower(email));

GRANT SELECT, UPDATE ON public.access_requests TO authenticated;
GRANT ALL ON public.access_requests TO service_role;

ALTER TABLE public.access_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Super admins read access requests"
  ON public.access_requests FOR SELECT TO authenticated
  USING (public.is_super_admin(auth.uid()));

CREATE POLICY "Super admins update access requests"
  ON public.access_requests FOR UPDATE TO authenticated
  USING (public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_super_admin(auth.uid()));

CREATE TRIGGER trg_access_requests_updated
  BEFORE UPDATE ON public.access_requests
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- =========================================================
-- email_templates: admin-configurable per-tenant templates
-- =========================================================
CREATE TABLE public.email_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  template_key text NOT NULL,
  subject text NOT NULL,
  body_html text NOT NULL,
  body_text text,
  placeholders jsonb NOT NULL DEFAULT '[]'::jsonb,
  trigger_event text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, template_key)
);

CREATE INDEX idx_email_templates_event ON public.email_templates(trigger_event);

GRANT SELECT ON public.email_templates TO authenticated;
GRANT ALL ON public.email_templates TO service_role;

ALTER TABLE public.email_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Tenant members can read their email templates"
  ON public.email_templates FOR SELECT TO authenticated
  USING (
    tenant_id IS NULL
    OR public.can_see_tenant(auth.uid(), (SELECT slug FROM public.tenants WHERE id = tenant_id))
  );

CREATE POLICY "Super admins manage email templates"
  ON public.email_templates FOR ALL TO authenticated
  USING (public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_super_admin(auth.uid()));

CREATE TRIGGER trg_email_templates_updated
  BEFORE UPDATE ON public.email_templates
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
