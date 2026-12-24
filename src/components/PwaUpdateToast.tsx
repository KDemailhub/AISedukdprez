import { useEffect } from 'react';
import { toast } from 'sonner';
import { subscribeToAppUpdate } from '@/lib/pwa/register';

/**
 * Tells the user when a newer build has been cached so an installed app never
 * silently keeps running an old shell.
 */
export function PwaUpdateToast() {
  useEffect(() => {
    const onUpdate = () => {
      toast('A new version is available', {
        description: 'Reload to get the latest features and fixes.',
        duration: Infinity,
        action: { label: 'Reload', onClick: () => window.location.reload() },
      });
    };
    return subscribeToAppUpdate(onUpdate);
  }, []);
  return null;
}
