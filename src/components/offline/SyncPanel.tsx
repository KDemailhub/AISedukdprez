import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useOffline } from '@/contexts/OfflineContext';
import { AlertTriangle, CloudOff, RefreshCw, Check } from 'lucide-react';

const ENTITY_LABEL: Record<string, string> = {
  course: 'Course',
  topic: 'Topic',
  course_canvas: 'Canvas appearance',
  topic_frame: 'Slide appearance',
  topic_media: 'Media link',
  sentence_media_link: 'Sentence media link',
};

const OP_LABEL: Record<string, string> = {
  insert: 'Created',
  update: 'Edited',
  delete: 'Removed',
};

function fieldPreview(value: unknown): string {
  if (value == null) return '—';
  const s = typeof value === 'string' ? value : JSON.stringify(value);
  const plain = s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return plain.length > 180 ? `${plain.slice(0, 180)}…` : plain || '—';
}

export function SyncPanel({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { pending, conflicts, failedCount, online, syncing, lastSyncAt, syncNow, retry, resolve } = useOffline();
  const queued = pending.filter((p) => p.state !== 'conflict');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {online ? <RefreshCw className="h-4 w-4" /> : <CloudOff className="h-4 w-4" />}
            Offline changes
          </DialogTitle>
          <DialogDescription>
            {online ? 'Connected.' : 'You are offline — changes are saved on this device.'}{' '}
            {lastSyncAt ? `Last sync ${new Date(lastSyncAt).toLocaleString()}.` : 'Not synced yet.'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => syncNow()} disabled={!online || syncing}>
            <RefreshCw className={`h-4 w-4 mr-2 ${syncing ? 'animate-spin' : ''}`} />
            Sync now
          </Button>
          {failedCount > 0 && (
            <Button size="sm" variant="outline" onClick={() => retry()} disabled={!online || syncing}>
              Retry {failedCount} failed
            </Button>
          )}
        </div>

        <ScrollArea className="max-h-[52vh] pr-3">
          {conflicts.length > 0 && (
            <div className="space-y-3 mb-4">
              <p className="text-sm font-semibold flex items-center gap-2 text-amber-500">
                <AlertTriangle className="h-4 w-4" /> Needs your decision ({conflicts.length})
              </p>
              {conflicts.map((c) => (
                <div key={c.id} className="rounded-lg border border-amber-500/40 p-3 space-y-2">
                  <div className="text-sm font-medium">
                    {ENTITY_LABEL[c.entity]} — {c.label || c.entityId.slice(0, 8)}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2 text-xs">
                    <div className="rounded-md bg-muted/50 p-2">
                      <div className="font-semibold mb-1">Your offline version</div>
                      {Object.entries(c.patch).map(([k, v]) => (
                        <div key={k}><span className="opacity-60">{k}: </span>{fieldPreview(v)}</div>
                      ))}
                    </div>
                    <div className="rounded-md bg-muted/50 p-2">
                      <div className="font-semibold mb-1">Server version</div>
                      {Object.keys(c.patch).map((k) => (
                        <div key={k}><span className="opacity-60">{k}: </span>{fieldPreview(c.serverRow?.[k])}</div>
                      ))}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => resolve(c.id, 'mine')}>Keep mine</Button>
                    <Button size="sm" variant="outline" onClick={() => resolve(c.id, 'server')}>Keep server</Button>
                    <Button size="sm" variant="ghost" onClick={() => resolve(c.id, 'skip')}>Discard mine</Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {queued.length === 0 && conflicts.length === 0 ? (
            <p className="text-sm text-muted-foreground flex items-center gap-2 py-6">
              <Check className="h-4 w-4" /> Everything is synced.
            </p>
          ) : (
            <div className="space-y-2">
              {queued.map((e) => (
                <div key={e.id} className="flex items-center justify-between rounded-md border border-border/50 px-3 py-2 text-sm">
                  <span className="truncate">
                    {OP_LABEL[e.op]} {ENTITY_LABEL[e.entity].toLowerCase()}
                    {e.label ? ` — ${e.label}` : ''}
                  </span>
                  <Badge variant={e.state === 'failed' ? 'destructive' : 'secondary'}>
                    {e.state === 'failed' ? 'failed' : 'pending'}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
