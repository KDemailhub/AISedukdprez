import { useState } from 'react';
import { Download, Smartphone, HardDrive, Loader2, RefreshCw } from 'lucide-react';
import { useInstallPrompt } from '@/hooks/useInstallPrompt';
import { useOffline } from '@/contexts/OfflineContext';
import { useToastContext } from '@/hooks/useToast';
import { checkForAppUpdate, shouldRegisterServiceWorker } from '@/lib/pwa/register';

/**
 * Settings block: install the app to the device and manage offline data.
 */
export function AppInstallSection() {
  const { canPrompt, installed, isIos, promptInstall } = useInstallPrompt();
  const { pendingCount, conflicts, offlineWriteEnabled, clearCache } = useOffline();
  const { addToast } = useToastContext();
  const [clearing, setClearing] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const queueBusy = pendingCount > 0 || conflicts.length > 0;

  return (
    <section>
      <div className="flex items-center gap-2 mb-3 text-sm font-medium text-muted-foreground">
        <Smartphone className="h-4 w-4" /> App &amp; offline
      </div>

      <div className="space-y-3">
        {installed ? (
          <p className="text-sm text-muted-foreground">Installed on this device.</p>
        ) : canPrompt ? (
          <button
            onClick={async () => {
              const outcome = await promptInstall();
              if (outcome === 'unavailable') addToast('Install is not available in this browser', 'info');
            }}
            className="w-full py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium flex items-center justify-center gap-2 min-h-[44px]"
          >
            <Download className="h-4 w-4" /> Install app
          </button>
        ) : isIos ? (
          <p className="text-sm text-muted-foreground">
            On iPhone/iPad: tap <span className="font-medium">Share</span> → <span className="font-medium">Add to Home Screen</span> to install.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Open the published app in Chrome or Edge and use the install icon in the address bar.
          </p>
        )}

        <p className="text-xs text-muted-foreground">
          {offlineWriteEnabled
            ? 'Offline authoring is enabled for your account: courses, topics and media links you change without a connection sync automatically when you are back online.'
            : 'Cached content stays viewable without a connection. Editing requires a connection for your role.'}
        </p>

        {shouldRegisterServiceWorker() && (
          <button
            onClick={async () => {
              setCheckingUpdate(true);
              try {
                const result = await checkForAppUpdate(true);
                if (result === 'current') addToast('You already have the latest version', 'success');
                if (result === 'unavailable') addToast('Could not check for updates. Try again when connected.', 'info');
              } finally {
                setCheckingUpdate(false);
              }
            }}
            disabled={checkingUpdate}
            className="w-full py-2.5 rounded-lg border border-border/50 text-sm font-medium disabled:opacity-50 flex items-center justify-center gap-2 min-h-[44px]"
          >
            {checkingUpdate ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Check for updates
          </button>
        )}

        <button
          onClick={async () => {
            setClearing(true);
            try {
              await clearCache();
              addToast('Offline cache cleared', 'success');
            } finally {
              setClearing(false);
            }
          }}
          disabled={queueBusy || clearing}
          title={queueBusy ? 'Sync your pending changes first' : undefined}
          className="w-full py-2.5 rounded-lg border border-border/50 text-sm font-medium disabled:opacity-50 flex items-center justify-center gap-2 min-h-[44px]"
        >
          {clearing ? <Loader2 className="h-4 w-4 animate-spin" /> : <HardDrive className="h-4 w-4" />}
          Clear offline data
        </button>
        {queueBusy && (
          <p className="text-xs text-amber-500">
            {pendingCount + conflicts.length} change(s) still waiting to sync — clearing is blocked until they are done.
          </p>
        )}
      </div>
    </section>
  );
}
