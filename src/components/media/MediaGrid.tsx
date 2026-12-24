import { useState, useCallback, useRef } from 'react';
import { Image, Video, FileText, Check, Edit2, X, Tag as TagIcon, Box } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MediaItem } from '@/hooks/useMedia';
import { ResilientMediaImage } from '@/components/media/ResilientMediaImage';

interface MediaGridProps {
  media: MediaItem[];
  selectedIds: Set<string>;
  onSelect: (id: string, mode: 'single' | 'add' | 'range') => void;
  onMediaClick: (media: MediaItem) => void;
  onMediaDoubleClick: (media: MediaItem) => void;
  onDragStart?: (media: MediaItem) => void;
  onDragEnd?: () => void;
  onDropTag?: (mediaId: string) => void;
  draggedTag?: string | null;
  isAuthenticated: boolean;
  editingId: string | null;
  editingName: string;
  onStartEdit: (media: MediaItem) => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  onEditNameChange: (name: string) => void;
  lastSelectedId: string | null;
  setLastSelectedId: (id: string | null) => void;
}

export function MediaGrid({
  media,
  selectedIds,
  onSelect,
  onMediaClick,
  onMediaDoubleClick,
  onDragStart,
  onDragEnd,
  onDropTag,
  draggedTag,
  isAuthenticated,
  editingId,
  editingName,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  onEditNameChange,
  lastSelectedId,
  setLastSelectedId,
}: MediaGridProps) {
  const gridRef = useRef<HTMLDivElement>(null);

  const handleClick = useCallback((e: React.MouseEvent, item: MediaItem) => {
    e.stopPropagation();
    
    if (e.shiftKey && lastSelectedId) {
      // Shift+Click: Range select
      onSelect(item.id, 'range');
    } else if (e.ctrlKey || e.metaKey) {
      // Ctrl/Cmd+Click: Add to selection
      onSelect(item.id, 'add');
    } else {
      // Regular click: Select single
      onSelect(item.id, 'single');
      onMediaClick(item);
    }
    
    setLastSelectedId(item.id);
  }, [lastSelectedId, onSelect, onMediaClick, setLastSelectedId]);

  const handleDoubleClick = useCallback((e: React.MouseEvent, item: MediaItem) => {
    e.stopPropagation();
    onMediaDoubleClick(item);
  }, [onMediaDoubleClick]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (draggedTag) {
      e.preventDefault();
      e.currentTarget.classList.add('ring-2', 'ring-primary');
    }
  }, [draggedTag]);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.currentTarget.classList.remove('ring-2', 'ring-primary');
  }, []);

  const handleDrop = useCallback((e: React.DragEvent, mediaId: string) => {
    e.preventDefault();
    e.currentTarget.classList.remove('ring-2', 'ring-primary');
    if (draggedTag && onDropTag) {
      // If this media is part of selection, apply to all selected
      if (selectedIds.has(mediaId) && selectedIds.size > 1) {
        // Handle in parent - apply to all selected
        selectedIds.forEach(id => onDropTag(id));
      } else {
        onDropTag(mediaId);
      }
    }
  }, [draggedTag, onDropTag, selectedIds]);

  return (
    <div 
      ref={gridRef}
      className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3"
    >
      {media.map((item) => {
        const isSelected = selectedIds.has(item.id);
        
        return (
          <div
            key={item.id}
            draggable={isAuthenticated}
            onDragStart={() => onDragStart?.(item)}
            onDragEnd={onDragEnd}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={(e) => handleDrop(e, item.id)}
            onClick={(e) => handleClick(e, item)}
            onDoubleClick={(e) => handleDoubleClick(e, item)}
            className={cn(
              'media-grid-item group cursor-pointer transition-all',
              isSelected && 'ring-2 ring-primary shadow-lg scale-[1.02]',
              draggedTag && 'hover:ring-2 hover:ring-primary/50'
            )}
          >
            {/* Selection Checkbox */}
            <div
              className={cn(
                'absolute top-2 left-2 z-10 w-5 h-5 rounded border-2 flex items-center justify-center transition-all',
                isSelected 
                  ? 'bg-primary border-primary' 
                  : 'bg-background/80 border-border opacity-0 group-hover:opacity-100'
              )}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(item.id, 'add');
                setLastSelectedId(item.id);
              }}
            >
              {isSelected && <Check className="h-3 w-3 text-primary-foreground" />}
            </div>

            {/* The stored file could not be found. The record is kept — this
                is not a deleted asset, so it must read differently. */}
            {item.file_missing && (
              <div className="absolute top-2 right-2 z-10 rounded bg-amber-500/90 px-1.5 py-0.5 text-[10px] font-medium text-white shadow" title="The file is missing from storage — the record is kept, re-upload to restore it">
                File missing
              </div>
            )}

            {/* Thumbnail */}
            <div className={cn('aspect-square overflow-hidden rounded-lg mb-2', item.file_missing && 'ring-1 ring-amber-500/60')}>
              {item.type === 'image' ? (
                <ResilientMediaImage
                  src={item.url}
                  alt={item.display_name}
                  className="w-full h-full object-cover"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
              ) : item.type === 'document' ? (
                <div className="relative w-full h-full bg-muted flex flex-col items-center justify-center gap-2">
                  <FileText className="h-10 w-10 text-primary/60" />
                  <span className="text-[10px] text-muted-foreground">PDF</span>
                </div>
              ) : item.type === 'model' ? (
                /* The still is captured on first view, so a brand-new model
                   shows the placeholder until someone opens it once. */
                <div className="relative w-full h-full bg-muted">
                  {item.poster_url ? (
                    <img src={item.poster_url} alt={item.display_name} className="w-full h-full object-cover" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Box className="h-10 w-10 text-emerald-500/60" />
                    </div>
                  )}
                  <div className="absolute bottom-1 left-1 rounded bg-emerald-600/90 px-1.5 py-0.5 text-[10px] font-medium text-white">3D</div>
                </div>
              ) : (
                <div className="relative w-full h-full bg-muted">
                  <video
                    src={item.url}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <Video className="h-8 w-8 text-muted-foreground" />
                  </div>
                </div>
              )}
            </div>

            {/* Name */}
            {editingId === item.id ? (
              <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                <input
                  type="text"
                  value={editingName}
                  onChange={(e) => onEditNameChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onSaveEdit();
                    if (e.key === 'Escape') onCancelEdit();
                  }}
                  className="flex-1 px-1 py-0.5 text-xs bg-muted rounded border border-border focus:outline-none focus:ring-1 focus:ring-primary"
                  autoFocus
                />
                <button onClick={onSaveEdit} className="p-0.5 bg-primary text-primary-foreground rounded">
                  <Check className="h-3 w-3" />
                </button>
                <button onClick={onCancelEdit} className="p-0.5 hover:bg-muted rounded">
                  <X className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1">
                <span className="text-xs text-muted-foreground truncate flex-1" title={item.display_name}>
                  {item.display_name}
                </span>
                {isAuthenticated && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onStartEdit(item);
                    }}
                    className="p-0.5 opacity-0 group-hover:opacity-100 hover:bg-muted rounded transition-opacity"
                  >
                    <Edit2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            )}

            {/* Tags */}
            {item.tags && item.tags.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1">
                {item.tags.slice(0, 3).map((tag, tagIndex) => (
                    <span
                    key={`${item.id}-tag-${tagIndex}`}
                    className="text-[10px] bg-primary/20 text-primary px-1.5 py-0.5 rounded"
                    title={tag}
                  >
                    {tag}
                  </span>
                ))}
                {item.tags.length > 3 && (
                  <span className="text-[10px] text-muted-foreground">
                    +{item.tags.length - 3}
                  </span>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}