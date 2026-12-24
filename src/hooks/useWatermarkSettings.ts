import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getAdminName, getLicenseFromSession } from '@/lib/license';

export type WatermarkPattern = 'drift' | 'bounce' | 'random-jump' | 'orbit';

export interface WatermarkSettings {
  id: string;
  tenant_id: string;
  opacity: number;
  size_pct: number;
  speed_pct: number;
  pattern: WatermarkPattern;
  caption_text: string;
  logo_url: string | null;
  enabled_new: boolean;
  enabled_existing: boolean;
  applied_from: string;
  updated_at: string;
  /** 1 = single roaming mark; 2 = two anti-correlated marks covering the frame. */
  mark_count: 1 | 2;
  /** Presenter spotlight halo radius in CSS px. */
  spotlight_radius_px: number;
  /** Presenter spotlight dim opacity outside the halo (0–1). */
  spotlight_dim_opacity: number;
}

/** Sensible defaults used when no per-tenant row exists yet. */
export const DEFAULT_WATERMARK: Omit<WatermarkSettings, 'id' | 'tenant_id' | 'applied_from' | 'updated_at'> = {
  opacity: 0.18,
  size_pct: 6,
  speed_pct: 60,
  pattern: 'drift',
  caption_text: 'inKD by Dr. Kartik Dholakia',
  logo_url: null,
  enabled_new: true,
  enabled_existing: true,
  mark_count: 1,
  spotlight_radius_px: 220,
  spotlight_dim_opacity: 0.85,
};

/**
 * Fetch the watermark configuration for the caller's current tenant. Falls
 * back to DEFAULT_WATERMARK when the tenant has no row yet so podcast
 * playback still gets a branded overlay out-of-the-box.
 */
export function useWatermarkSettings() {
  const [settings, setSettings] = useState<WatermarkSettings | null>(null);
  const [loading, setLoading] = useState(true);

  const refetch = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await (supabase as any)
        .from('watermark_settings')
        .select('*')
        .maybeSingle();
      if (error) throw error;
      setSettings((data as WatermarkSettings) ?? null);
    } catch (err) {
      console.warn('[useWatermarkSettings]', err);
      setSettings(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refetch(); }, [refetch]);

  // Memoize so consumers can safely depend on `settings` without re-render loops.
  const effective: WatermarkSettings = useMemo(() => (
    settings ?? ({
      id: 'default',
      tenant_id: 'default',
      applied_from: new Date(0).toISOString(),
      updated_at: new Date().toISOString(),
      ...DEFAULT_WATERMARK,
    } as WatermarkSettings)
  ), [settings]);

  /**
   * Decide whether to render the watermark for a specific piece of content
   * given its creation date. Honors the "apply to existing content" toggle.
   */
  const shouldShowFor = useCallback(
    (contentCreatedAt?: string | null) => {
      if (!effective) return false;
      const created = contentCreatedAt ? new Date(contentCreatedAt).getTime() : Date.now();
      const gate = new Date(effective.applied_from).getTime();
      if (created >= gate) return effective.enabled_new;
      return effective.enabled_existing;
    },
    [effective]
  );

  // Retained for admin panel convenience.
  const adminName = getAdminName(getLicenseFromSession());

  return { settings: effective, hasCustom: !!settings, loading, refetch, shouldShowFor, adminName };
}