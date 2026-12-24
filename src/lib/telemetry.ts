/**
 * Activity events — tier 2, fire-and-forget.
 *
 * Writes a row to `public.app_events` so the super-admin dashboard can show
 * what the workspace is actually doing (which modules get used, presentations
 * started, media added, imports/exports) rather than AI usage alone.
 *
 * Rules, deliberately:
 *  - Never throws, never awaits in a UI path, never uses `.select()` — the
 *    table allows INSERT to any signed-in user but SELECT only to super-admins,
 *    so asking for the row back would break logging for everyone else.
 *  - Never touches the write-status indicator. A lost event is a lost event.
 *  - Payloads carry ids, counts and durations only. No page text, no file
 *    contents, no personal data beyond the signed-in user id.
 */
import { supabase } from '@/integrations/supabase/client';
import { getAdminName, getLicenseFromSession } from '@/lib/license';

export type ActivityEvent =
  | 'view_change'
  | 'ai_call'
  | 'media_upload'
  | 'media_delete'
  | 'media_annotate'
  | 'topic_save'
  | 'topic_revision_restore'
  | 'presenter_start'
  | 'presenter_end'
  | 'podcast_start'
  | 'podcast_play'
  | 'drawing_save'
  | 'export'
  | 'import'
  | (string & {});

/** Collapse identical repeats fired within this window (ms). */
const DEDUPE_MS = 1500;
const lastSeen = new Map<string, number>();

export function trackEvent(event_type: ActivityEvent, payload?: Record<string, unknown>): void {
  const key = `${event_type}:${JSON.stringify(payload ?? {})}`;
  const now = Date.now();
  const prev = lastSeen.get(key);
  if (prev && now - prev < DEDUPE_MS) return;
  lastSeen.set(key, now);
  if (lastSeen.size > 200) lastSeen.clear();

  void (async () => {
    try {
      const { data } = await supabase.auth.getUser();
      if (!data?.user?.id) return;
      await supabase.from('app_events').insert({
        user_id: data.user.id,
        admin_name: getAdminName(getLicenseFromSession()) ?? undefined,
        event_type,
        payload: (payload ?? undefined) as never,
      });
    } catch {
      /* telemetry must never break the app */
    }
  })();
}

/** Time something and record how long it took, in whole seconds. */
export function startTimedEvent(event_type: ActivityEvent, payload?: Record<string, unknown>) {
  const started = Date.now();
  trackEvent(event_type, payload);
  return (endType: ActivityEvent, endPayload?: Record<string, unknown>) =>
    trackEvent(endType, { ...payload, ...endPayload, seconds: Math.round((Date.now() - started) / 1000) });
}
