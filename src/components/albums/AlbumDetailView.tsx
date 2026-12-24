import { useState, useEffect, useCallback } from 'react';
import { MediaItem } from '@/hooks/useMedia';
import { Album, useAlbums } from '@/hooks/useAlbums';
import { 
  ArrowLeft, Play, Plus, Trash2, GripVertical, X, Image 
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AlbumSlideshow } from './AlbumSlideshow';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { cn } from '@/lib/utils';

interface AlbumDetailViewProps {
  album: Album;
  onBack: () => void;
  onAddMedia: () => void;
  canEdit?: boolean;
  canReorder?: boolean; // Separate permission for reordering
}

export function AlbumDetailView({ 
  album, 
  onBack, 
  onAddMedia,
  canEdit = false,
  canReorder = false // Default: no reorder permission for presenter
}: AlbumDetailViewProps) {
  const { getAlbumMedia, removeMediaFromAlbum, reorderAlbumMedia } = useAlbums();
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showSlideshow, setShowSlideshow] = useState(false);
  const [slideshowIndex, setSlideshowIndex] = useState(0);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [selectedForRemoval, setSelectedForRemoval] = useState<Set<string>>(new Set());

  useEffect(() => {
    loadMedia();
  }, [album.id]);

  const loadMedia = async () => {
    setLoading(true);
    try {
      const items = await getAlbumMedia(album.id);
      setMedia(items);
    } finally {
      setLoading(false);
    }
  };

  const handleStartSlideshow = (index = 0) => {
    setSlideshowIndex(index);
    setShowSlideshow(true);
  };

  const [pendingRemoval, setPendingRemoval] = useState(false);

  const handleRemoveSelected = async () => {
    if (selectedForRemoval.size === 0) return;
    setPendingRemoval(true);
  };

  const confirmRemoveSelected = async () => {
    await removeMediaFromAlbum(album.id, Array.from(selectedForRemoval));
    setSelectedForRemoval(new Set());
    await loadMedia();
    setPendingRemoval(false);
  };

  // Drag and drop reordering
  const handleDragStart = (index: number) => {
    setDraggedIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;

    const newMedia = [...media];
    const [draggedItem] = newMedia.splice(draggedIndex, 1);
    newMedia.splice(index, 0, draggedItem);
    
    setMedia(newMedia);
    setDraggedIndex(index);
  };

  const handleDragEnd = async () => {
    if (draggedIndex !== null) {
      const orderedIds = media.map(m => m.id);
      await reorderAlbumMedia(album.id, orderedIds);
    }
    setDraggedIndex(null);
  };

  const toggleSelection = (mediaId: string) => {
    const newSelected = new Set(selectedForRemoval);
    if (newSelected.has(mediaId)) {
      newSelected.delete(mediaId);
    } else {
      newSelected.add(mediaId);
    }
    setSelectedForRemoval(newSelected);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 sm:p-4 border-b border-border">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <Button variant="ghost" size="icon" onClick={onBack} className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-semibold truncate">{album.name}</h2>
            {album.description && (
              <p className="text-xs sm:text-sm text-muted-foreground truncate">{album.description}</p>
            )}
          </div>
        </div>
        
        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
          {selectedForRemoval.size > 0 && canEdit && (
            <Button variant="destructive" size="sm" onClick={handleRemoveSelected} className="min-h-[44px] sm:min-h-0">
              <Trash2 className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Remove {selectedForRemoval.size}</span>
            </Button>
          )}
          
          {media.length > 0 && (
            <Button onClick={() => handleStartSlideshow(0)} className="min-h-[44px] sm:min-h-0">
              <Play className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Play Slideshow</span>
            </Button>
          )}
          
          {canEdit && (
            <Button variant="outline" onClick={onAddMedia} className="min-h-[44px] sm:min-h-0">
              <Plus className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Add Media</span>
            </Button>
          )}
        </div>
      </div>

      {/* Media grid */}
      <div className="flex-1 overflow-auto p-4">
        {media.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 text-muted-foreground">
            <Image className="h-16 w-16 mb-4 opacity-30" />
            <p className="text-lg">No media in this album</p>
            {canEdit && (
              <Button variant="outline" className="mt-4" onClick={onAddMedia}>
                <Plus className="h-4 w-4 mr-2" />
                Add Media
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            {media.map((item, index) => (
              <div
                key={item.id}
                draggable={canReorder}
                onDragStart={() => canReorder && handleDragStart(index)}
                onDragOver={(e) => canReorder && handleDragOver(e, index)}
                onDragEnd={() => canReorder && handleDragEnd()}
                className={cn(
                  "group relative aspect-square rounded-lg overflow-hidden bg-muted border-2 transition-all cursor-pointer",
                  selectedForRemoval.has(item.id) 
                    ? "border-destructive ring-2 ring-destructive/50" 
                    : "border-transparent hover:border-primary/50",
                  draggedIndex === index && "opacity-50"
                )}
              >
                {/* Drag handle - only for users with reorder permission */}
                {canReorder && (
                  <div className="absolute top-2 left-2 z-10 p-1 rounded bg-black/50 opacity-0 group-hover:opacity-100 cursor-grab">
                    <GripVertical className="h-4 w-4 text-white" />
                  </div>
                )}
                
                {/* Selection checkbox */}
                {canEdit && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSelection(item.id);
                    }}
                    className={cn(
                      "absolute top-2 right-2 z-10 p-1 rounded transition-all",
                      selectedForRemoval.has(item.id)
                        ? "bg-destructive text-white"
                        : "bg-black/50 text-white opacity-0 group-hover:opacity-100"
                    )}
                  >
                    {selectedForRemoval.has(item.id) ? (
                      <X className="h-4 w-4" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                  </button>
                )}

                {/* Media content */}
                <div 
                  className="w-full h-full"
                  onClick={() => handleStartSlideshow(index)}
                >
                  {item.type === 'image' ? (
                    <img
                      src={item.url}
                      alt={item.display_name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="relative w-full h-full">
                      <video
                        src={item.url}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                        <div className="w-10 h-10 rounded-full bg-white/90 flex items-center justify-center">
                          <Play className="h-5 w-5 text-primary ml-0.5" />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Name overlay */}
                <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/70 to-transparent">
                  <p className="text-xs text-white truncate">{item.display_name}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Slideshow overlay */}
      {showSlideshow && media.length > 0 && (
        <AlbumSlideshow
          albumName={album.name}
          media={media}
          initialIndex={slideshowIndex}
          onClose={() => setShowSlideshow(false)}
        />
      )}
      <ConfirmDialog
        open={pendingRemoval}
        onOpenChange={(open) => !open && setPendingRemoval(false)}
        description={`Remove ${selectedForRemoval.size} item(s) from album?`}
        confirmLabel="Remove"
        variant="destructive"
        onConfirm={confirmRemoveSelected}
      />
    </div>
  );
}
