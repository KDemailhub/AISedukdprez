import { useState, forwardRef } from 'react';
import { X, Tag, Plus, Check } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

interface BulkTagDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  allTags: string[];
  selectedMediaCount: number;
  onApplyTags: (tagsToAdd: string[], tagsToRemove: string[]) => void;
}

const BulkTagDialog = forwardRef<HTMLDivElement, BulkTagDialogProps>(({
  open,
  onOpenChange,
  allTags,
  selectedMediaCount,
  onApplyTags,
}, ref) => {
  const [tagsToAdd, setTagsToAdd] = useState<string[]>([]);
  const [tagsToRemove, setTagsToRemove] = useState<string[]>([]);
  const [newTag, setNewTag] = useState('');

  const handleAddNewTag = () => {
    const tag = newTag.trim().toLowerCase();
    if (tag && !tagsToAdd.includes(tag)) {
      setTagsToAdd([...tagsToAdd, tag]);
      setNewTag('');
    }
  };

  const toggleTagToAdd = (tag: string) => {
    if (tagsToAdd.includes(tag)) {
      setTagsToAdd(tagsToAdd.filter(t => t !== tag));
    } else {
      setTagsToAdd([...tagsToAdd, tag]);
      setTagsToRemove(tagsToRemove.filter(t => t !== tag));
    }
  };

  const toggleTagToRemove = (tag: string) => {
    if (tagsToRemove.includes(tag)) {
      setTagsToRemove(tagsToRemove.filter(t => t !== tag));
    } else {
      setTagsToRemove([...tagsToRemove, tag]);
      setTagsToAdd(tagsToAdd.filter(t => t !== tag));
    }
  };

  const handleApply = () => {
    onApplyTags(tagsToAdd, tagsToRemove);
    setTagsToAdd([]);
    setTagsToRemove([]);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent ref={ref} className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Tag className="h-5 w-5 text-primary" />
            Bulk Tag {selectedMediaCount} Item{selectedMediaCount !== 1 ? 's' : ''}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Add new tag */}
          <div>
            <label className="text-sm font-medium mb-2 block">Add New Tag</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddNewTag()}
                placeholder="Enter tag name..."
                className="flex-1 px-3 py-2 text-sm rounded-lg bg-muted border border-border/50 focus:outline-none focus:ring-2 focus:ring-primary"
              />
              <button
                onClick={handleAddNewTag}
                disabled={!newTag.trim()}
                className="px-3 py-2 rounded-lg bg-primary text-primary-foreground text-sm disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Existing tags */}
          {allTags.length > 0 && (
            <div>
              <label className="text-sm font-medium mb-2 block">Existing Tags</label>
              <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto p-2 bg-muted/30 rounded-lg">
                {allTags.map((tag) => (
                  <button
                    key={tag}
                    onClick={() => {
                      if (tagsToAdd.includes(tag)) {
                        toggleTagToAdd(tag);
                      } else if (tagsToRemove.includes(tag)) {
                        toggleTagToRemove(tag);
                      } else {
                        toggleTagToAdd(tag);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      toggleTagToRemove(tag);
                    }}
                    className={cn(
                      'px-2 py-1 text-xs rounded-full border transition-all',
                      tagsToAdd.includes(tag)
                        ? 'bg-primary text-primary-foreground border-primary'
                        : tagsToRemove.includes(tag)
                        ? 'bg-destructive/20 text-destructive border-destructive line-through'
                        : 'bg-muted border-border/50 hover:border-primary/50'
                    )}
                    title="Click to add, right-click to remove"
                  >
                    {tag}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Click to add • Right-click to remove
              </p>
            </div>
          )}

          {/* Preview */}
          {(tagsToAdd.length > 0 || tagsToRemove.length > 0) && (
            <div className="p-3 bg-muted/50 rounded-lg">
              {tagsToAdd.length > 0 && (
                <div className="mb-2">
                  <span className="text-xs font-medium text-green-500">Adding:</span>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {tagsToAdd.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-xs bg-green-500/20 text-green-500 rounded-full"
                      >
                        {tag}
                        <button
                          onClick={() => setTagsToAdd(tagsToAdd.filter(t => t !== tag))}
                          className="hover:text-green-400"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {tagsToRemove.length > 0 && (
                <div>
                  <span className="text-xs font-medium text-destructive">Removing:</span>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {tagsToRemove.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-xs bg-destructive/20 text-destructive rounded-full"
                      >
                        {tag}
                        <button
                          onClick={() => setTagsToRemove(tagsToRemove.filter(t => t !== tag))}
                          className="hover:text-destructive/70"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <button
            onClick={() => onOpenChange(false)}
            className="px-4 py-2 text-sm rounded-lg hover:bg-muted transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleApply}
            disabled={tagsToAdd.length === 0 && tagsToRemove.length === 0}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm disabled:opacity-50"
          >
            <Check className="h-4 w-4" />
            Apply Changes
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
});

BulkTagDialog.displayName = 'BulkTagDialog';

export { BulkTagDialog };
