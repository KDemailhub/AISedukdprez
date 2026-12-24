import { useState, useMemo } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { MediaItem } from '@/hooks/useMedia';
import { Search, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SearchModeToggle } from '@/components/ui/search-mode-toggle';
import { matchesSearch, SearchMode } from '@/lib/searchUtils';

interface AddMediaToAlbumDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mediaItems: MediaItem[];
  existingMediaIds: string[];
  onSubmit: (mediaIds: string[]) => Promise<void>;
}

export function AddMediaToAlbumDialog({
  open,
  onOpenChange,
  mediaItems,
  existingMediaIds,
  onSubmit,
}: AddMediaToAlbumDialogProps) {
  const [search, setSearch] = useState('');
  const [searchMode, setSearchMode] = useState<SearchMode>('partial');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);

  // Filter out already added media and apply search with modes
  const availableMedia = useMemo(() => {
    return mediaItems.filter(m => {
      if (existingMediaIds.includes(m.id)) return false;
      if (search.trim()) {
        // Search against display name, filename, AND all tags
        const searchFields = [
          m.display_name,
          m.name,
          ...(m.tags || [])
        ];
        return matchesSearch(search, { mode: searchMode, fields: searchFields });
      }
      return true;
    });
  }, [mediaItems, existingMediaIds, search, searchMode]);

  const toggleSelect = (id: string) => {
    const newSelected = new Set(selected);
    if (newSelected.has(id)) {
      newSelected.delete(id);
    } else {
      newSelected.add(id);
    }
    setSelected(newSelected);
  };

  const handleSubmit = async () => {
    if (selected.size === 0) return;
    
    setLoading(true);
    try {
      await onSubmit(Array.from(selected));
      setSelected(new Set());
      setSearch('');
      onOpenChange(false);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add Media to Album</DialogTitle>
        </DialogHeader>
        
        {/* Search with Mode Toggle */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name or tags..."
              className="pl-10"
            />
          </div>
          <SearchModeToggle mode={searchMode} onModeChange={setSearchMode} />
        </div>
        <p className="text-[10px] text-muted-foreground -mt-2">
          Searching names and tags • Mode: {searchMode}
        </p>

        {/* Media grid */}
        <ScrollArea className="h-[400px]">
          {availableMedia.length === 0 ? (
            <div className="flex items-center justify-center h-32 text-muted-foreground">
              {existingMediaIds.length === mediaItems.length
                ? 'All media already in this album'
                : 'No media found'}
            </div>
          ) : (
            <div className="grid grid-cols-4 sm:grid-cols-5 gap-3 p-1">
              {availableMedia.map((item) => (
                <button
                  key={item.id}
                  onClick={() => toggleSelect(item.id)}
                  className={cn(
                    "relative aspect-square rounded-lg overflow-hidden border-2 transition-all",
                    selected.has(item.id)
                      ? "border-primary ring-2 ring-primary/50"
                      : "border-transparent hover:border-primary/30"
                  )}
                >
                  {item.type === 'image' ? (
                    <img
                      src={item.url}
                      alt={item.display_name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <video
                      src={item.url}
                      className="w-full h-full object-cover"
                    />
                  )}
                  
                  {/* Selection indicator */}
                  {selected.has(item.id) && (
                    <div className="absolute inset-0 bg-primary/20 flex items-center justify-center">
                      <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center">
                        <Check className="h-5 w-5 text-primary-foreground" />
                      </div>
                    </div>
                  )}
                  
                  {/* Name and tags */}
                  <div className="absolute inset-x-0 bottom-0 p-1 bg-gradient-to-t from-black/60 to-transparent">
                    <p className="text-[10px] text-white truncate">{item.display_name}</p>
                    {item.tags && item.tags.length > 0 && (
                      <p className="text-[8px] text-white/70 truncate">
                        {item.tags.slice(0, 2).join(', ')}
                        {item.tags.length > 2 && ` +${item.tags.length - 2}`}
                      </p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </ScrollArea>

        <DialogFooter className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">
            {selected.size} item(s) selected
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button 
              onClick={handleSubmit} 
              disabled={selected.size === 0 || loading}
            >
              {loading ? 'Adding...' : `Add ${selected.size} Item(s)`}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
