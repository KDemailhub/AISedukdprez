import { useState } from 'react';
import { CloudOff, RefreshCw, CloudUpload, AlertTriangle } from 'lucide-react';
import { useOffline } from '@/contexts/OfflineContext';
import { SyncPanel } from './SyncPanel';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/**
 * Compact header chip: connectivity + pending offline changes.
 * Hidden entirely when online, synced and nothing is queued.
 */
export function OfflineIndicator({ className = '' }: { className?: string }) {
  const { online, pendingCount, conflicts, syncing, offlineWriteEnabled } = useOffline();
  const [open, setOpen] = useState(false);

  const hasWork = pendingCount > 0 || conflicts.length > 0;
  if (online && !hasWork) return null;

  const label = !online
    ? pendingCount > 0
      ? `Offline · ${pendingCount} pending`
      : 'Offline'
    : conflicts.length > 0
      ? `${conflicts.length} conflict${conflicts.length > 1 ? 's' : ''}`
      : `${pendingCount} pending`;


  const Icon = !online ? CloudOff : conflicts.length > 0 ? AlertTriangle : syncing ? RefreshCw : CloudUpload;

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => { if (offlineWriteEnabled) setOpen(true); }}
            aria-label={`Sync status: ${label}`}
            className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-xs font-medium transition-colors min-h-[32px] ${
              conflicts.length > 0
                ? 'border-amber-500/50 text-amber-500 bg-amber-500/10'
                : !online
                  ? 'border-border/50 text-muted-foreground bg-muted/50'
                  : 'border-primary/40 text-primary bg-primary/10'
            } ${className}`}
          >
            <Icon className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{label}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent>
          {!online
            ? offlineWriteEnabled
              ? 'Offline — your changes are saved on this device and will sync automatically.'
              : 'Offline — viewing cached content. Editing needs a connection.'
            : 'Offline changes waiting to sync'}
        </TooltipContent>
      </Tooltip>
      {offlineWriteEnabled && <SyncPanel open={open} onOpenChange={setOpen} />}
    </>
  );
}
