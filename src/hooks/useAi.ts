/**
 * useAi — single funnel for every AI call from the client.
 *
 * Centralizes:
 *  - rate-limit (429) and credit-exhausted (402) UX
 *  - error surfacing via toast
 *  - telemetry of every call
 *  - automatic refresh of the credit meter shown in SettingsSheet
 *
 * Existing edge functions are untouched; this hook just wraps invoke().
 */
import { useCallback, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToastContext } from '@/hooks/useToast';
import { useTelemetry } from '@/hooks/useTelemetry';

export type AiFunctionName =
  | 'generate-course'
  | 'generate-topic-content'
  | 'knowledge-query'
  | 'suggest-topic-images'
  | 'parse-document'
  | (string & {});

interface InvokeOptions<TBody> {
  body: TBody;
  /** Friendly name shown in error toasts. */
  label?: string;
}

export function useAi() {
  const [loading, setLoading] = useState(false);
  const { addToast } = useToastContext();
  const { track } = useTelemetry();

  const invoke = useCallback(
    async <TResp = unknown, TBody = unknown>(
      fn: AiFunctionName,
      opts: InvokeOptions<TBody>,
    ): Promise<TResp | null> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        addToast('AI features need an internet connection.', 'error');
        return null;
      }
      setLoading(true);
      const startedAt = Date.now();
      const notifyUsageChanged = () => {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('ai-usage-changed'));
        }
      };
      try {
        const { data, error } = await supabase.functions.invoke(fn, { body: opts.body });

        if (error) {
          // supabase-js wraps non-2xx as FunctionsHttpError; inspect status if present.
          const status = (error as { context?: { status?: number } })?.context?.status;
          if (status === 429) {
            addToast('Slow down — too many AI requests this minute. Try again shortly.', 'error');
          } else if (status === 402) {
            addToast('Monthly AI credit limit reached. Contact your administrator.', 'error');
            notifyUsageChanged();
          } else {
            addToast(`${opts.label ?? 'AI request'} failed: ${error.message}`, 'error');
          }
          track('ai_call', { fn, ok: false, status, ms: Date.now() - startedAt });
          return null;
        }

        notifyUsageChanged();
        track('ai_call', { fn, ok: true, ms: Date.now() - startedAt });
        return data as TResp;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        addToast(`${opts.label ?? 'AI request'} failed: ${msg}`, 'error');
        track('ai_call', { fn, ok: false, error: msg, ms: Date.now() - startedAt });
        return null;
      } finally {
        setLoading(false);
      }
    },
    [addToast, track],
  );

  return { invoke, loading };
}
