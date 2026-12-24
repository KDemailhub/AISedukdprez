import { useEffect, useState } from 'react';

/**
 * Reliable connectivity signal: browser `online` events plus a lightweight
 * periodic reachability probe against our backend health endpoint.
 */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState<boolean>(
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);

    let cancelled = false;
    const probe = async () => {
      if (!navigator.onLine) {
        setOnline(false);
        return;
      }
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 6000);
        const resp = await fetch('/api/health', {
          method: 'GET',
          cache: 'no-store',
          signal: ctrl.signal,
        });
        clearTimeout(t);
        if (!cancelled) setOnline(resp.ok);
      } catch {
        if (!cancelled) setOnline(false);
      }
    };

    const id = setInterval(probe, 30_000);
    return () => {
      cancelled = true;
      clearInterval(id);
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  return online;
}
