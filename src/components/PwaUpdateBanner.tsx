import { useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { subscribeToAppUpdate, checkForAppUpdate } from '@/lib/pwa/register';

/** How long "hide" tucks the bar away before it comes back. */
const SNOOZE_MS = 10 * 60 * 1000;

/**
 * A slim, persistent reminder that a newer build is ready.
 *
 * The toast alone was too easy to miss, which left people running an old shell
 * with older language/audio behaviour. This bar cannot be dismissed for good —
 * hiding it only snoozes it.
 */
export function PwaUpdateBanner() {
  const [ready, setReady] = useState(false);
  const [hidden, setHidden] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeToAppUpdate(() => setReady(true));
    const recheck = () => { void checkForAppUpdate(); };
    window.addEventListener('focus', recheck);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', recheck);
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);

  if (!ready || hidden) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-0 top-0 z-[10050] flex items-center justify-center gap-3 bg-primary px-3 py-2 text-primary-foreground shadow-lg"
    >
      <span className="text-sm font-medium">A new version is available</span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md bg-primary-foreground/15 px-3 text-sm font-semibold hover:bg-primary-foreground/25"
      >
        <RefreshCw className="h-3.5 w-3.5" /> Reload
      </button>
      <button
        type="button"
        aria-label="Hide for now"
        title="Hide for now"
        onClick={() => {
          setHidden(true);
          timer.current = window.setTimeout(() => setHidden(false), SNOOZE_MS);
        }}
        className="rounded-md p-1 hover:bg-primary-foreground/15"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
