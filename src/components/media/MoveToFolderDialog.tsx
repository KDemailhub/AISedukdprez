import { useState } from 'react';
import { Folder, FolderOpen, ChevronRight, ChevronDown, ArrowRight, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MediaFolder } from '@/hooks/useFolders';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type FolderActionMode = 'move' | 'copy';

interface MoveToFolderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  folders: MediaFolder[];
  onMove: (folderId: string) => void;
  onCopy?: (folderId: string) => void;
  selectedCount: number;
  allowCopy?: boolean;
}

export function MoveToFolderDialog({ open, onOpenChange, folders, onMove, onCopy, selectedCount, allowCopy = false }: MoveToFolderDialogProps) {
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [mode, setMode] = useState<FolderActionMode>('move');

  const toggleExpand = (id: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const getChildFolders = (parentId: string | null): MediaFolder[] => {
    return folders.filter(f => f.parent_id === parentId);
  };

  const renderFolder = (folder: MediaFolder, depth: number = 0) => {
    const children = getChildFolders(folder.id);
    const isExpanded = expandedFolders.has(folder.id);
    const isSelected = selectedFolderId === folder.id;

    return (
      <div key={folder.id}>
        <button
          onClick={() => setSelectedFolderId(folder.id)}
          className={cn(
            'w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-colors',
            isSelected ? 'bg-primary/15 text-primary' : 'hover:bg-muted'
          )}
          style={{ paddingLeft: `${12 + depth * 20}px` }}
        >
          {children.length > 0 && (
            <button onClick={(e) => { e.stopPropagation(); toggleExpand(folder.id); }} className="p-0.5">
              {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            </button>
          )}
          {!children.length && <span className="w-4" />}
          <Folder className="h-4 w-4" />
          <span className="truncate">{folder.name}</span>
        </button>
        {isExpanded && children.map(child => renderFolder(child, depth + 1))}
      </div>
    );
  };

  const handleSubmit = () => {
    if (!selectedFolderId) return;
    if (mode === 'copy' && onCopy) {
      onCopy(selectedFolderId);
    } else {
      onMove(selectedFolderId);
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {mode === 'copy' ? 'Copy' : 'Move'} {selectedCount} item{selectedCount !== 1 ? 's' : ''} to folder
          </DialogTitle>
        </DialogHeader>

        {/* Mode toggle */}
        {allowCopy && onCopy && (
          <div className="flex items-center gap-1 p-1 bg-muted rounded-lg">
            <button
              onClick={() => setMode('move')}
              className={cn(
                'flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-sm transition-colors',
                mode === 'move' ? 'bg-background shadow-sm font-medium' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <ArrowRight className="h-3.5 w-3.5" />
              Move
            </button>
            <button
              onClick={() => setMode('copy')}
              className={cn(
                'flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-sm transition-colors',
                mode === 'copy' ? 'bg-background shadow-sm font-medium' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Copy className="h-3.5 w-3.5" />
              Copy
            </button>
          </div>
        )}
        
        <div className="max-h-64 overflow-y-auto border border-border/50 rounded-lg p-2 space-y-0.5">
          <button
            onClick={() => setSelectedFolderId('root')}
            className={cn(
              'w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-colors',
              selectedFolderId === 'root' ? 'bg-primary/15 text-primary' : 'hover:bg-muted'
            )}
          >
            <FolderOpen className="h-4 w-4" />
            <span>Root (no folder)</span>
          </button>
          {getChildFolders(null).map(folder => renderFolder(folder))}
        </div>

        <div className="flex justify-end gap-2">
          <button
            onClick={() => onOpenChange(false)}
            className="px-4 py-2 rounded-lg text-sm hover:bg-muted transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={!selectedFolderId}
            className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm hover:bg-primary/90 disabled:opacity-50 transition-colors"
          >
            {mode === 'copy' ? 'Copy Here' : 'Move Here'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
