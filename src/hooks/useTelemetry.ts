/**
 * useTelemetry — hook wrapper around the shared activity logger.
 *
 * The real implementation lives in `@/lib/telemetry` so non-React code can log
 * too. Kept as a hook for existing call sites.
 */
import { useCallback } from 'react';
import { trackEvent, type ActivityEvent } from '@/lib/telemetry';

export type TelemetryEvent = ActivityEvent;

export function useTelemetry() {
  const track = useCallback(
    (event_type: TelemetryEvent, payload?: Record<string, unknown>) => trackEvent(event_type, payload),
    [],
  );
  return { track };
}
