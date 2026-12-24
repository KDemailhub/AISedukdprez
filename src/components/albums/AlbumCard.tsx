import { Album } from '@/hooks/useAlbums';
import { Folder, MoreVertical, Edit2, Copy, Trash2, Image, Download, Loader2, Check } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

interface AlbumCardProps {
  album: Album;
  onOpen: () => void;
  onEdit?: () => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
  onDownload?: () => void;
  canEdit?: boolean;
  /** Set when the album is shared from another tenant. */
  readOnlyReason?: string | null;
  isDownloading?: boolean;
  isSelected?: boolean;
  onToggleSelect?: (e: React.MouseEvent) => void;
}

export function AlbumCard({ 
  album, 
  onOpen, 
  onEdit, 
  onDuplicate, 
  onDelete,
  onDownload,
  canEdit = false,
  readOnlyReason = null,
  isDownloading = false,
  isSelected = false,
  onToggleSelect,
}: AlbumCardProps) {
  const hasActions = !!(onEdit || onDuplicate || onDelete);
  const hasDownload = !!onDownload;
  
  const handleClick = (e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      e.stopPropagation();
      onToggleSelect?.(e);
    } else {
      onOpen();
    }
  };

  return (
    <div
      className={cn(
        "group relative aspect-square rounded-xl overflow-hidden bg-muted border border-border hover:border-primary/50 transition-all cursor-pointer",
        isSelected && "ring-2 ring-primary border-primary"
      )}
      onClick={handleClick}
    >
      {/* Selection checkbox */}
      {onToggleSelect && (
        <div
          className={cn(
            'absolute top-2 left-2 z-10 transition-opacity',
            isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          )}
          onClick={(e) => { e.stopPropagation(); onToggleSelect(e); }}
        >
          <div className={cn(
            'w-5 h-5 rounded border-2 flex items-center justify-center transition-colors',
            isSelected ? 'bg-primary border-primary' : 'bg-background/80 border-border hover:border-primary'
          )}>
            {isSelected && <Check className="h-3 w-3 text-primary-foreground" />}
          </div>
        </div>
      )}

      {/* Cover image or placeholder */}
      {album.cover_url ? (
        <img
          src={album.cover_url}
          alt={album.name}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary/10 to-accent/10">
          <Folder className="h-16 w-16 text-primary/40" />
        </div>
      )}

      {/* Overlay with album info */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent flex flex-col justify-end p-4">
        <div className="flex items-start justify-between">
          <div className="flex-1 min-w-0">
            <h3 className="text-white font-semibold truncate" title={album.name}>{album.name}</h3>
            {readOnlyReason && (
              <p className="text-[10px] text-white/70 truncate" title={readOnlyReason} data-testid="read-only-reason">{readOnlyReason}</p>
            )}
            <p className="text-white/70 text-sm flex items-center gap-1">
              <Image className="h-3 w-3" />
              {album.media_count || 0} items
            </p>
          </div>
          
          {(hasActions || hasDownload) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  onClick={(e) => e.stopPropagation()}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors opacity-0 group-hover:opacity-100"
                >
                  <MoreVertical className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                {hasDownload && (
                  <>
                    <DropdownMenuItem 
                      onClick={onDownload}
                      disabled={isDownloading || (album.media_count || 0) === 0}
                    >
                      {isDownloading ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : (
                        <Download className="h-4 w-4 mr-2" />
                      )}
                      Download Album
                    </DropdownMenuItem>
                    {hasActions && <DropdownMenuSeparator />}
                  </>
                )}
                {onEdit && (
                  <DropdownMenuItem onClick={onEdit}>
                    <Edit2 className="h-4 w-4 mr-2" />
                    Rename
                  </DropdownMenuItem>
                )}
                {onDuplicate && (
                  <DropdownMenuItem onClick={onDuplicate}>
                    <Copy className="h-4 w-4 mr-2" />
                    Duplicate
                  </DropdownMenuItem>
                )}
                {onDelete && (
                  <DropdownMenuItem 
                    onClick={onDelete}
                    className="text-destructive focus:text-destructive"
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Delete
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
    </div>
  );
}
