import { Check, Image, Video, FileText, Edit2, X , Box } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MediaItem } from '@/hooks/useMedia';
import { format } from 'date-fns';

interface MediaListViewProps {
  media: MediaItem[];
  selectedIds: Set<string>;
  selectedMedia: MediaItem | null;
  onMediaClick: (media: MediaItem, index: number, e: React.MouseEvent) => void;
  onToggleSelection: (mediaId: string, index: number, e: React.MouseEvent) => void;
  onDoubleClick: (media: MediaItem) => void;
  isAuthenticated: boolean;
  editingId: string | null;
  editingName: string;
  onStartEdit: (media: MediaItem) => void;
  onSaveEdit: () => void;
  onEditNameChange: (name: string) => void;
  sortColumn: string;
  sortDirection: 'asc' | 'desc';
  onSort: (column: string) => void;
  getTopicName: (topicId: string) => string | null;
  onDragStart: (media: MediaItem, e: React.DragEvent) => void;
}

export function MediaListView({
  media,
  selectedIds,
  selectedMedia,
  onMediaClick,
  onToggleSelection,
  onDoubleClick,
  isAuthenticated,
  editingId,
  editingName,
  onStartEdit,
  onSaveEdit,
  onEditNameChange,
  sortColumn,
  sortDirection,
  onSort,
  getTopicName,
  onDragStart,
}: MediaListViewProps) {
  const SortHeader = ({ column, label, className }: { column: string; label: string; className?: string }) => (
    <button
      onClick={() => onSort(column)}
      className={cn('flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors', className)}
    >
      {label}
      {sortColumn === column && (
        <span className="text-primary">{sortDirection === 'asc' ? '↑' : '↓'}</span>
      )}
    </button>
  );

  const getTypeIcon = (type: string) => {
    if (type === 'image') return <Image className="h-3.5 w-3.5 text-blue-400" />;
    if (type === 'video') return <Video className="h-3.5 w-3.5 text-purple-400" />;
    if (type === 'model') return <Box className="h-3.5 w-3.5 text-emerald-400" />;
    return <FileText className="h-3.5 w-3.5 text-amber-400" />;
  };

  const formatSize = (size: number | null) => {
    if (!size) return '—';
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(0)} KB`;
    return `${(size / 1024 / 1024).toFixed(1)} MB`;
  };

  return (
    <div className="w-full">
      {/* Header */}
      <div className="grid grid-cols-[32px_48px_1fr_120px_80px_80px_120px] gap-2 px-3 py-2 border-b border-border/50 bg-muted/30 rounded-t-lg">
        <div />
        <div />
        <SortHeader column="name" label="Name" />
        <SortHeader column="tags" label="Tags" />
        <SortHeader column="size" label="Size" />
        <SortHeader column="date" label="Date" />
        <SortHeader column="topics" label="Topics" />
      </div>

      {/* Rows */}
      <div className="divide-y divide-border/30">
        {media.map((item, index) => {
          const isSelected = selectedIds.has(item.id);
          const isActive = selectedMedia?.id === item.id;

          return (
            <div
              key={item.id}
              draggable={isAuthenticated}
              onDragStart={(e) => onDragStart(item, e)}
              onClick={(e) => onMediaClick(item, index, e)}
              onDoubleClick={() => onDoubleClick(item)}
              className={cn(
                'grid grid-cols-[32px_48px_1fr_120px_80px_80px_120px] gap-2 px-3 py-2 items-center cursor-pointer transition-colors text-xs',
                isSelected && 'bg-primary/10',
                isActive && 'bg-primary/5 border-l-2 border-l-primary',
                !isSelected && !isActive && 'hover:bg-muted/30'
              )}
            >
              {/* Checkbox */}
              <div
                className="flex items-center justify-center"
                onClick={(e) => onToggleSelection(item.id, index, e)}
              >
                <div className={cn(
                  'w-4 h-4 rounded border-2 flex items-center justify-center transition-colors',
                  isSelected ? 'bg-primary border-primary' : 'border-border hover:border-primary'
                )}>
                  {isSelected && <Check className="h-2.5 w-2.5 text-primary-foreground" />}
                </div>
              </div>

              {/* Thumbnail */}
              <div className="w-10 h-10 rounded overflow-hidden bg-muted flex-shrink-0">
                {item.type === 'image' ? (
                  <img src={item.url} alt="" className="w-full h-full object-cover" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                ) : item.type === 'model' ? (
                  item.poster_url ? (
                    <img src={item.poster_url} alt="" className="w-full h-full object-cover" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Box className="h-4 w-4 text-muted-foreground" />
                    </div>
                  )
                ) : item.type === 'video' ? (
                  <div className="w-full h-full flex items-center justify-center">
                    <Video className="h-4 w-4 text-muted-foreground" />
                  </div>
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <FileText className="h-4 w-4 text-muted-foreground" />
                  </div>
                )}
              </div>

              {/* Name */}
              <div className="flex items-center gap-2 min-w-0">
                {getTypeIcon(item.type)}
                {editingId === item.id ? (
                  <div className="flex gap-1 flex-1" onClick={(e) => e.stopPropagation()}>
                    <input
                      value={editingName}
                      onChange={(e) => onEditNameChange(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') onSaveEdit(); }}
                      className="flex-1 px-1 py-0.5 text-xs bg-muted rounded border border-border focus:outline-none focus:ring-1 focus:ring-primary"
                      autoFocus
                    />
                    <button onClick={onSaveEdit} className="p-0.5 text-primary"><Check className="h-3 w-3" /></button>
                  </div>
                ) : (
                  <>
                    <span className="truncate" title={item.display_name}>{item.display_name}</span>
                    {item.file_missing && (
                      <span className="flex-shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 border border-amber-500/30" title="The file is missing from storage — the record is kept, re-upload to restore it">
                        File missing
                      </span>
                    )}
                  </>
                )}

                {isAuthenticated && !editingId && (
                  <button
                    onClick={(e) => { e.stopPropagation(); onStartEdit(item); }}
                    className="p-0.5 opacity-0 group-hover:opacity-100 hover:bg-muted rounded"
                  >
                    <Edit2 className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>

              {/* Tags */}
              <div className="flex flex-wrap gap-0.5 overflow-hidden max-h-5">
                {item.tags?.slice(0, 2).map((tag, i) => (
                  <span key={i} className="text-[9px] bg-primary/20 text-primary px-1 rounded whitespace-nowrap" title={tag}>{tag}</span>
                ))}
                {(item.tags?.length || 0) > 2 && (
                  <span className="text-[9px] text-muted-foreground">+{(item.tags?.length || 0) - 2}</span>
                )}
              </div>

              {/* Size */}
              <span className="text-muted-foreground">{formatSize(item.file_size)}</span>

              {/* Date */}
              <span className="text-muted-foreground">{format(new Date(item.created_at), 'MMM d')}</span>

              {/* Topics */}
              <div className="flex flex-wrap gap-0.5 overflow-hidden max-h-5">
                {item.topic_ids?.slice(0, 1).map(tid => {
                  const name = getTopicName(tid);
                  return name ? (
                    <span key={tid} className="text-[9px] bg-accent/20 text-accent-foreground px-1 rounded whitespace-nowrap truncate">{name}</span>
                  ) : null;
                })}
                {(item.topic_ids?.length || 0) > 1 && (
                  <span className="text-[9px] text-muted-foreground">+{(item.topic_ids?.length || 0) - 1}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
