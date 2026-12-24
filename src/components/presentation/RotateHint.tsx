import { useEffect, useState } from 'react';
import { RotateCw, X } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';

const KEY = 'inkd.rotateHint.dismissed';

function isPortrait(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerHeight > window.innerWidth;
}

/**
 * Gentle, dismissible nudge shown only on phones held upright inside the
 * presentation and audio-lesson surfaces. Slides are 16:9, so a portrait phone
 * shows them very small. It never blocks anything and disappears by itself the
 * moment the phone is turned sideways.
 */
export function RotateHint() {
  const isMobile = useIsMobile();
  const [portrait, setPortrait] = useState(isPortrait);
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
  });

  useEffect(() => {
    const update = () => setPortrait(isPortrait());
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  if (!isMobile || !portrait || dismissed) return null;

  return (
    <div className="pointer-events-auto fixed inset-x-3 top-3 z-[10040] flex items-center gap-2 rounded-xl border border-white/15 bg-black/70 px-3 py-2 text-white shadow-xl backdrop-blur-md">
      <RotateCw className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 text-xs leading-snug">Turn your phone sideways for the full slide.</span>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => {
          setDismissed(true);
          try { localStorage.setItem(KEY, '1'); } catch { /* ignore */ }
        }}
        className="rounded-md p-1 hover:bg-white/10"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
