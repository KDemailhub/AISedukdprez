import { useState } from 'react';
import { MediaItem } from '@/hooks/useMedia';
import { Unlink, GripVertical, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

interface DraggableMediaGridProps {
  media: MediaItem[];
  onReorder: (mediaIds: string[]) => void;
  onUnlink?: (mediaId: string) => void;
  canEdit?: boolean;
}

export function DraggableMediaGrid({ 
  media, 
  onReorder, 
  onUnlink,
  canEdit = true 
}: DraggableMediaGridProps) {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const handleDragStart = (e: React.DragEvent, mediaId: string) => {
    e.dataTransfer.effectAllowed = 'move';
    setDraggedId(mediaId);
  };

  const handleDragOver = (e: React.DragEvent, mediaId: string) => {
    e.preventDefault();
    if (mediaId !== draggedId) {
      setDragOverId(mediaId);
    }
  };

  const handleDragEnd = () => {
    if (draggedId && dragOverId) {
      const mediaIds = media.map(m => m.id);
      const fromIndex = mediaIds.indexOf(draggedId);
      const toIndex = mediaIds.indexOf(dragOverId);
      
      if (fromIndex !== -1 && toIndex !== -1) {
        const newOrder = [...mediaIds];
        newOrder.splice(fromIndex, 1);
        newOrder.splice(toIndex, 0, draggedId);
        onReorder(newOrder);
      }
    }
    setDraggedId(null);
    setDragOverId(null);
  };

  const handleDragLeave = () => {
    setDragOverId(null);
  };

  if (media.length === 0) return null;

  /**
   * Touch alternative to dragging: move a picture one place left or right.
   * Uses the same `onReorder` contract as the drag path, so there is only one
   * write path for ordering.
   */
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= media.length) return;
    const ids = media.map((m) => m.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved);
    onReorder(ids);
  };

  return (
    <div className="mt-6">
      <h3 className="text-sm font-medium text-muted-foreground mb-3 flex items-center gap-2">
        Attached Media
        {canEdit && <span className="text-xs opacity-60">(drag, or use the arrows, to reorder)</span>}
      </h3>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">

        {media.map((item, index) => (
          <div
            key={item.id}
            draggable={canEdit}
            onDragStart={(e) => handleDragStart(e, item.id)}
            onDragOver={(e) => handleDragOver(e, item.id)}
            onDragEnd={handleDragEnd}
            onDragLeave={handleDragLeave}
            className={cn(
              'media-grid-item p-2 group relative transition-all',
              draggedId === item.id && 'opacity-50 scale-95',
              dragOverId === item.id && 'ring-2 ring-primary',
              canEdit && 'cursor-grab active:cursor-grabbing'
            )}
          >
            {canEdit && (
              <div className="absolute top-1 left-1 p-1 bg-background/80 rounded opacity-0 group-hover:opacity-100 transition-opacity z-10">
                <GripVertical className="h-3 w-3 text-muted-foreground" />
              </div>
            )}
            
            <div className="absolute top-1 right-1 bg-primary/80 text-primary-foreground text-[10px] px-1.5 py-0.5 rounded font-medium z-10">
              {index + 1}
            </div>
            
            {item.type === 'image' ? (
              <img src={item.url} alt={item.display_name} className="w-full h-24 object-cover rounded" />
            ) : (
              <video src={item.url} className="w-full h-24 object-cover rounded" />
            )}
            <p className="text-xs text-muted-foreground truncate mt-1">{item.display_name}</p>

            {canEdit && media.length > 1 && (
              <div className="mt-1 flex items-center justify-between">
                <button
                  onClick={(e) => { e.stopPropagation(); move(index, -1); }}
                  disabled={index === 0}
                  className="h-9 w-9 inline-flex items-center justify-center rounded bg-muted/70 hover:bg-muted disabled:opacity-30"
                  aria-label="Move earlier"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); move(index, 1); }}
                  disabled={index === media.length - 1}
                  className="h-9 w-9 inline-flex items-center justify-center rounded bg-muted/70 hover:bg-muted disabled:opacity-30"
                  aria-label="Move later"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}


            
            {canEdit && onUnlink && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onUnlink(item.id);
                }}
                className="absolute bottom-8 right-3 p-2 bg-destructive/80 hover:bg-destructive rounded transition-opacity opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
                title="Unlink"
              >
                <Unlink className="h-3 w-3 text-destructive-foreground" />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
