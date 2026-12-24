ALTER TABLE public.watermark_settings
  ADD COLUMN IF NOT EXISTS spotlight_radius_px integer NOT NULL DEFAULT 220,
  ADD COLUMN IF NOT EXISTS spotlight_dim_opacity numeric NOT NULL DEFAULT 0.85;