import { useActivity } from '@/contexts/ActivityContext';
import { Loader2, Cloud, CloudOff, Upload, Save, Tag, Trash2, RefreshCw, AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useState, useEffect } from 'react';
import { useWriteStatus } from '@/hooks/useWriteStatus';
import { clearWriteRejections, dismissWriteRejection } from '@/lib/db/write';

interface ActivityIndicatorProps {
  isOnline: boolean;
  /** Last time the database CONFIRMED a write by returning the affected row. */
  lastSynced: Date | null;
  isSyncing: boolean;
}

function formatAgo(d: Date | null) {
  if (!d) return 'No saves yet this session';
  const mins = Math.floor((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'Just now';
  if (mins === 1) return '1 min ago';
  if (mins < 60) return `${mins} mins ago`;
  return d.toLocaleTimeString();
}

export function ActivityIndicator({ isOnline, lastSynced, isSyncing }: ActivityIndicatorProps) {
  const { activities, isActive, currentActivity } = useActivity();
  const { rejections } = useWriteStatus();
  const [showPulse, setShowPulse] = useState(false);

  useEffect(() => {
    if (isActive) {
      setShowPulse(true);
      const timer = setTimeout(() => setShowPulse(false), 500);
      return () => clearTimeout(timer);
    }
  }, [isActive, activities.length]);

  // An unacknowledged rejection outranks everything: never show a green tick
  // over work the database refused.
  if (rejections.length > 0) {
    return (
      <Popover>
        <PopoverTrigger asChild>
          <button
            className="flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium bg-destructive/10 text-destructive border border-destructive/30 hover:bg-destructive/15 transition-colors"
            aria-label={`${rejections.length} changes not saved`}
          >
            <AlertTriangle className="h-4 w-4" />
            <span className="hidden sm:inline">
              {rejections.length} not saved
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80 p-0">
          <div className="p-3 border-b border-border/50">
            <p className="text-sm font-semibold text-destructive">Changes not saved</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              The database did not store these. They may have been refused, or the item may no longer exist.
            </p>
          </div>
          <div className="max-h-64 overflow-y-auto divide-y divide-border/50">
            {rejections.map((r) => (
              <div key={r.id} className="p-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium">{r.label}</span>
                  <button
                    onClick={() => dismissWriteRejection(r.id)}
                    className="text-muted-foreground hover:text-foreground shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
                <p className="text-muted-foreground mt-1 break-words">{r.message}</p>
                <p className="text-muted-foreground/70 mt-1">
                  {r.table} · {r.op} · {new Date(r.at).toLocaleTimeString()}
                </p>
              </div>
            ))}
          </div>
          <div className="p-2 border-t border-border/50">
            <button
              onClick={clearWriteRejections}
              className="w-full text-xs py-1.5 rounded-md hover:bg-muted transition-colors"
            >
              Dismiss all
            </button>
          </div>
        </PopoverContent>
      </Popover>
    );
  }

  const getActivityIcon = () => {
    if (!currentActivity) {
      if (isSyncing) return <RefreshCw className="h-4 w-4 animate-spin" />;
      return isOnline ? <Cloud className="h-4 w-4" /> : <CloudOff className="h-4 w-4" />;
    }
    switch (currentActivity.type) {
      case 'upload': return <Upload className="h-4 w-4" />;
      case 'save': return <Save className="h-4 w-4" />;
      case 'sync':
      case 'backup': return <RefreshCw className="h-4 w-4" />;
      case 'tag': return <Tag className="h-4 w-4" />;
      case 'delete': return <Trash2 className="h-4 w-4" />;
      default: return <Loader2 className="h-4 w-4" />;
    }
  };

  const getStatusColor = () => {
    if (isActive || isSyncing) return 'text-primary';
    if (!isOnline) return 'text-amber-500';
    return lastSynced ? 'text-green-500' : 'text-muted-foreground';
  };

  const getStatusText = () => {
    if (currentActivity) return currentActivity.message;
    if (isSyncing) return 'Saving…';
    if (!isOnline) return 'Offline';
    // "Saved" is only ever claimed off a confirmed write, never off connectivity.
    return lastSynced ? `Saved · ${formatAgo(lastSynced)}` : 'No changes yet';
  };

  const getTooltipContent = () => {
    if (activities.length === 0) {
      return !isOnline
        ? 'Working offline — changes are queued on this device'
        : `Last confirmed save: ${formatAgo(lastSynced)}`;
    }
    return (
      <div className="space-y-1">
        <p className="font-medium">Active operations:</p>
        {activities.map((a) => (
          <p key={a.id} className="text-xs text-muted-foreground">• {a.message}</p>
        ))}
      </div>
    );
  };

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <div className={cn(
            "flex items-center gap-1.5 px-2 py-1 rounded-md text-xs transition-all duration-200",
            getStatusColor(),
            showPulse && "scale-110"
          )}>
            <div className={cn("relative", (isActive || isSyncing) && "animate-pulse")}>
              {getActivityIcon()}
              {(isActive || isSyncing) && (
                <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-primary animate-ping" />
              )}
            </div>
            <span className="hidden md:inline max-w-[140px] truncate">
              {getStatusText()}
            </span>
            {activities.length > 1 && (
              <span className="text-[10px] bg-primary/20 px-1 rounded">
                +{activities.length - 1}
              </span>
            )}
          </div>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {getTooltipContent()}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
