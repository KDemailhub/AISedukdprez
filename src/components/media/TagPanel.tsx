import { useState, useMemo, useCallback } from 'react';
import { Tag, Plus, Edit2, Trash2, X, Check, Search, GripVertical } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useMediaStore } from '@/hooks/useMediaStore';
import { SearchModeToggle } from '@/components/ui/search-mode-toggle';
import { matchesSearch, SearchMode } from '@/lib/searchUtils';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

interface TagPanelProps {
  allTags: string[];
  selectedTags: string[];
  onTagSelect: (tag: string) => void;
  onTagDeselect: (tag: string) => void;
  onTagCtrlSelect?: (tag: string) => void;
  onTagRename: (oldTag: string, newTag: string) => void;
  onTagDelete: (tag: string) => void;
  onTagCreate: (tag: string) => void;
  onDragStart: (tag: string) => void;
  onDragEnd: () => void;
  onMediaDropOnTag?: (tag: string) => void;
  isAuthenticated: boolean;
  draggedTag: string | null;
  draggedMedia?: boolean;
  /**
   * Touch-friendly alternative to dragging a tag onto pictures: when items are
   * selected, each tag shows an "Apply" button that calls the SAME handler the
   * drop path uses. Desktop drag-and-drop is unchanged.
   */
  selectionCount?: number;
  onApplyTagToSelection?: (tag: string) => void;

}

export function TagPanel({
  allTags,
  selectedTags,
  onTagSelect,
  onTagDeselect,
  onTagCtrlSelect,
  onTagRename,
  onTagDelete,
  onTagCreate,
  onDragStart,
  onDragEnd,
  onMediaDropOnTag,
  isAuthenticated,
  draggedTag,
  draggedMedia = false,
  selectionCount = 0,
  onApplyTagToSelection,

}: TagPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<SearchMode>('partial');
  const [newTagName, setNewTagName] = useState('');
  const [editingTag, setEditingTag] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [showCreateInput, setShowCreateInput] = useState(false);
  const [pendingDeleteTag, setPendingDeleteTag] = useState<string | null>(null);

  const { standaloneTags, addBulkStandaloneTags, removeStandaloneTag } = useMediaStore();

  // Merge database tags with standalone tags
  const mergedTags = useMemo(() => {
    const combined = new Set([...allTags, ...standaloneTags]);
    return Array.from(combined).sort();
  }, [allTags, standaloneTags]);

  // Filter tags using search mode
  const filteredTags = useMemo(() => {
    if (!searchQuery.trim()) return mergedTags;
    return mergedTags.filter(tag => 
      matchesSearch(searchQuery, { mode: searchMode, fields: [tag] })
    );
  }, [mergedTags, searchQuery, searchMode]);

  // Create bulk tags from input (space/comma separated)
  const handleCreateTags = () => {
    const input = newTagName.trim();
    if (!input) return;

    const createdTags = addBulkStandaloneTags(input);
    if (createdTags.length > 0) {
      // Also call onTagCreate for each new tag that's not already in allTags
      createdTags.forEach(tag => {
        if (!allTags.includes(tag)) {
          onTagCreate(tag);
        }
      });
    }
    setNewTagName('');
    setShowCreateInput(false);
  };

  const handleRenameTag = () => {
    if (editingTag && editingName.trim()) {
      const newName = editingName.trim().toLowerCase();
      if (newName !== editingTag && !mergedTags.includes(newName)) {
        onTagRename(editingTag, newName);
      }
    }
    setEditingTag(null);
    setEditingName('');
  };

  const handleDeleteTag = (tag: string) => {
    setPendingDeleteTag(tag);
  };

  const confirmDeleteTag = () => {
    if (pendingDeleteTag) {
      onTagDelete(pendingDeleteTag);
      if (standaloneTags.has(pendingDeleteTag)) {
        removeStandaloneTag(pendingDeleteTag);
      }
      setPendingDeleteTag(null);
    }
  };

  // Check if a tag is standalone only (not yet attached to any media)
  const isStandaloneOnly = (tag: string) => {
    return standaloneTags.has(tag) && !allTags.includes(tag);
  };

  return (
    <>
    <div className="glass-panel border-r border-border/50 w-56 flex flex-col">
      <div className="p-3 border-b border-border/50">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Tag className="h-4 w-4 text-primary" />
            Tags
          </h3>
          {isAuthenticated && (
            <button
              onClick={() => setShowCreateInput(true)}
              className="p-1 hover:bg-muted rounded transition-colors"
              title="Create new tags (separate with spaces or commas)"
            >
              <Plus className="h-4 w-4" />
            </button>
          )}
        </div>
        
        {/* Search Tags with Mode Toggle */}
        <div className="flex items-center gap-1">
          <div className="relative flex-1">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter tags..."
              className="w-full pl-7 pr-2 py-1.5 text-xs rounded bg-muted border border-border/50 focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
          <SearchModeToggle 
            mode={searchMode} 
            onModeChange={setSearchMode}
            size="sm"
          />
        </div>
      </div>

      {/* Create New Tags */}
      {showCreateInput && isAuthenticated && (
        <div className="p-2 border-b border-border/50 bg-muted/30">
          <div className="flex gap-1">
            <input
              type="text"
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleCreateTags()}
              placeholder="tag1 tag2 tag3..."
              className="flex-1 px-2 py-1 text-xs rounded bg-background border border-border/50 focus:outline-none focus:ring-1 focus:ring-primary"
              autoFocus
            />
            <button
              onClick={handleCreateTags}
              className="p-1 bg-primary text-primary-foreground rounded hover:bg-primary/90"
              title="Create tags"
            >
              <Check className="h-3 w-3" />
            </button>
            <button
              onClick={() => { setShowCreateInput(false); setNewTagName(''); }}
              className="p-1 hover:bg-muted rounded"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          <p className="text-[10px] text-muted-foreground mt-1">
            Separate multiple tags with spaces or commas
          </p>
        </div>
      )}

      {/* Tags List */}
      <div className="flex-1 overflow-y-auto scrollbar-thin p-2 space-y-1">
        {filteredTags.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-4">
            {mergedTags.length === 0 ? 'No tags yet' : 'No matching tags'}
          </p>
        ) : (
          filteredTags.map((tag) => (
            <div
              key={tag}
              draggable={isAuthenticated}
              onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', tag);
                e.dataTransfer.effectAllowed = 'copy';
                onDragStart(tag);
              }}
              onDragEnd={onDragEnd}
              onDragOver={(e) => {
                // Accept media drops on tags
                if (draggedMedia) {
                  e.preventDefault();
                  e.stopPropagation();
                  e.currentTarget.classList.add('ring-2', 'ring-primary', 'bg-primary/20');
                }
              }}
              onDragLeave={(e) => {
                e.currentTarget.classList.remove('ring-2', 'ring-primary', 'bg-primary/20');
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.classList.remove('ring-2', 'ring-primary', 'bg-primary/20');
                if (draggedMedia && onMediaDropOnTag) {
                  onMediaDropOnTag(tag);
                }
              }}
              className={cn(
                'group flex items-center gap-1 px-2 py-1.5 rounded text-sm transition-all',
                selectedTags.includes(tag)
                  ? 'bg-primary text-primary-foreground'
                  : isStandaloneOnly(tag)
                  ? 'bg-muted/50 border border-dashed border-border/70'
                  : 'hover:bg-muted',
                isAuthenticated && 'cursor-grab active:cursor-grabbing',
                draggedTag === tag && 'opacity-50 scale-95',
                draggedMedia && 'hover:ring-2 hover:ring-primary/50'
              )}
            >
              {isAuthenticated && (
                <GripVertical className="h-3 w-3 opacity-0 group-hover:opacity-50 flex-shrink-0" />
              )}
              
              {editingTag === tag ? (
                <div className="flex-1 flex gap-1">
                  <input
                    type="text"
                    value={editingName}
                    onChange={(e) => setEditingName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleRenameTag()}
                    onBlur={handleRenameTag}
                    className="flex-1 px-1 py-0.5 text-xs bg-background rounded border border-border focus:outline-none text-foreground"
                    autoFocus
                    onClick={(e) => e.stopPropagation()}
                  />
                  <button
                    onClick={(e) => { e.stopPropagation(); handleRenameTag(); }}
                    className="p-0.5 hover:bg-background/50 rounded"
                  >
                    <Check className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <>
                  <button
                    onClick={(e) => {
                      if (e.ctrlKey || e.metaKey) {
                        // Ctrl+Click: toggle multi-select
                        if (onTagCtrlSelect) {
                          onTagCtrlSelect(tag);
                        } else if (selectedTags.includes(tag)) {
                          onTagDeselect(tag);
                        } else {
                          onTagSelect(tag);
                        }
                      } else {
                        // Single click: select only this tag (deselect others)
                        if (selectedTags.includes(tag) && selectedTags.length === 1) {
                          onTagDeselect(tag);
                        } else {
                          onTagSelect(tag);
                        }
                      }
                    }}
                    className="flex-1 text-left truncate text-xs"
                    title={tag}
                  >
                    {tag}
                    {isStandaloneOnly(tag) && (
                      <span className="ml-1 text-[9px] text-muted-foreground">(new)</span>
                    )}
                  </button>

                  {isAuthenticated && selectionCount > 0 && onApplyTagToSelection && (
                    <button
                      onClick={(e) => { e.stopPropagation(); onApplyTagToSelection(tag); }}
                      className="flex-shrink-0 px-2 py-1 rounded bg-accent/80 hover:bg-accent text-[10px] font-medium min-h-[32px]"
                      title={`Apply "${tag}" to ${selectionCount} selected item${selectionCount === 1 ? '' : 's'}`}
                    >
                      Apply
                    </button>
                  )}


                  
                  {isAuthenticated && (
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingTag(tag);
                          setEditingName(tag);
                        }}
                        className="p-0.5 hover:bg-background/50 rounded"
                        title="Rename tag"
                      >
                        <Edit2 className="h-3 w-3" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteTag(tag);
                        }}
                        className="p-0.5 hover:bg-destructive/20 hover:text-destructive rounded"
                        title="Delete tag"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          ))
        )}
      </div>

      {/* Selected count */}
      {selectedTags.length > 0 && (
        <div className="p-2 border-t border-border/50 text-xs text-muted-foreground">
          {selectedTags.length} tag{selectedTags.length !== 1 ? 's' : ''} selected
          <button
            onClick={() => selectedTags.forEach(t => onTagDeselect(t))}
            className="ml-2 text-primary hover:underline"
          >
            Clear
          </button>
        </div>
      )}

      {/* Drop zone indicator */}
      {draggedMedia && (
        <div className="p-2 border-t border-primary/50 bg-primary/10 text-xs text-primary text-center animate-pulse">
          Drop media on a tag to apply
        </div>
      )}
    </div>
      <ConfirmDialog
        open={!!pendingDeleteTag}
        onOpenChange={(open) => !open && setPendingDeleteTag(null)}
        description={`Delete tag "${pendingDeleteTag}"? This will remove it from all media items.`}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={confirmDeleteTag}
      />
    </>
  );
}
