import { useState } from 'react';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Download } from 'lucide-react';

interface OfflineExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Tenant default for the watermark toggle. */
  defaultIncludeWatermark?: boolean;
  onConfirm: (options: { includeWatermark: boolean }) => void;
}

/**
 * Small pre-flight dialog for the offline canvas bundle. Currently the only
 * choice is whether to burn the tenant watermark into the exported deck —
 * shared by Presenter, Canvas editor and Podcast so all three behave alike.
 */
export function OfflineExportDialog({
  open, onOpenChange, defaultIncludeWatermark = true, onConfirm,
}: OfflineExportDialogProps) {
  const [includeWatermark, setIncludeWatermark] = useState(defaultIncludeWatermark);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Export for offline use</DialogTitle>
          <DialogDescription>
            Builds a self-contained ZIP — unzip it and open index.html with no network.
          </DialogDescription>
        </DialogHeader>

        <label className="flex items-start gap-3 rounded-lg border border-border/60 p-3 cursor-pointer">
          <Checkbox
            checked={includeWatermark}
            onCheckedChange={(v) => setIncludeWatermark(v === true)}
            className="mt-0.5"
          />
          <span className="text-sm">
            <span className="font-medium">Include watermark</span>
            <span className="block text-muted-foreground text-xs mt-0.5">
              Adds the roaming brand mark to the exported deck. Turn off for a clean, smaller bundle.
            </span>
          </span>
        </label>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => { onOpenChange(false); onConfirm({ includeWatermark }); }}>
            <Download className="h-4 w-4 mr-2" /> Export
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
