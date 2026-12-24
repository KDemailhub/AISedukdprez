import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useLicense } from '@/contexts/LicenseContext';

/**
 * AI credit gauge backed by the server-side `ai_usage` table.
 * Server-side enforcement happens inside each AI edge function via
 * `check_and_increment_ai_usage`; this hook is for UI display only.
 */
export function useAiCredits() {
  const { aiCreditsLimit } = useLicense();
  const [creditsUsed, setCreditsUsed] = useState<number>(0);

  const refresh = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      setCreditsUsed(0);
      return;
    }
    const month = new Date().toISOString().slice(0, 7); // YYYY-MM
    const { data } = await supabase
      .from('ai_usage')
      .select('count')
      .eq('user_id', user.id)
      .eq('month', month)
      .maybeSingle();
    setCreditsUsed(data?.count ?? 0);
  }, []);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 30_000);
    const onChanged = () => refresh();
    if (typeof window !== 'undefined') {
      window.addEventListener('ai-usage-changed', onChanged);
    }
    return () => {
      clearInterval(id);
      if (typeof window !== 'undefined') {
        window.removeEventListener('ai-usage-changed', onChanged);
      }
    };
  }, [refresh]);

  const creditsLimit = aiCreditsLimit;
  const remaining = creditsLimit != null ? Math.max(0, creditsLimit - creditsUsed) : null;
  const canUseAi = creditsLimit == null || creditsUsed < creditsLimit;

  // Kept for backward compatibility; real enforcement is server-side.
  const recordUsage = useCallback(() => { refresh(); }, [refresh]);
  const checkAndRecord = useCallback((): boolean => {
    refresh();
    return canUseAi;
  }, [canUseAi, refresh]);

  return {
    creditsUsed,
    creditsLimit,
    remaining,
    canUseAi,
    recordUsage,
    checkAndRecord,
    refresh,
  };
}
