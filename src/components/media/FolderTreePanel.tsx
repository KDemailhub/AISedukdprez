import { useState, useCallback } from 'react';
import { 
  Folder, FolderOpen, FolderPlus, ChevronRight, ChevronDown, 
  Edit2, Trash2, Check, X, Plus, Image, Video, FileText, Clock, 
  Tag, Link2, Unlink2, Sparkles
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { MediaFolder } from '@/hooks/useFolders';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

export type SmartCollection = 
  | 'all' | 'images' | 'videos' | 'documents' 
  | 'recent-7' | 'recent-30' | 'untagged' | 'linked' | 'unlinked';

interface FolderTreePanelProps {
  folders: MediaFolder[];
  selectedFolderId: string | null;
  selectedCollection: SmartCollection | null;
  onSelectFolder: (id: string | null) => void;
  onSelectCollection: (collection: SmartCollection | null) => void;
  onCreateFolder: (name: string, parentId: string | null) => void;
  onRenameFolder: (id: string, name: string) => void;
  onDeleteFolder: (id: string) => void;
  onDropMediaOnFolder: (folderId: string, mediaIds: string[]) => void;
  isAuthenticated: boolean;
  isUploaderOnly?: boolean;
  isSuperAdmin?: boolean;
  currentUserId?: string;
  mediaCountByFolder: Record<string, number>;
  totalMedia: number;
  imageCount: number;
  videoCount: number;
  documentCount: number;
  recentCount: number;
  untaggedCount: number;
  linkedCount: number;
  unlinkedCount: number;
}

export function FolderTreePanel({
  folders,
  selectedFolderId,
  selectedCollection,
  onSelectFolder,
  onSelectCollection,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onDropMediaOnFolder,
  isAuthenticated,
  isUploaderOnly = false,
  isSuperAdmin = false,
  currentUserId,
  mediaCountByFolder,
  totalMedia,
  imageCount,
  videoCount,
  documentCount,
  recentCount,
  untaggedCount,
  linkedCount,
  unlinkedCount,
}: FolderTreePanelProps) {
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [creatingIn, setCreatingIn] = useState<string | null | undefined>(undefined); // undefined = not creating
  const [newFolderName, setNewFolderName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);
  const [pendingDeleteFolder, setPendingDeleteFolder] = useState<MediaFolder | null>(null);

  const toggleExpand = (id: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handleCreateFolder = () => {
    if (!newFolderName.trim()) return;
    onCreateFolder(newFolderName.trim(), creatingIn ?? null);
    setNewFolderName('');
    setCreatingIn(undefined);
  };

  const handleRename = (id: string) => {
    if (!editingName.trim()) return;
    onRenameFolder(id, editingName.trim());
    setEditingId(null);
  };

  const getChildFolders = (parentId: string | null): MediaFolder[] => {
    return folders.filter(f => f.parent_id === parentId).sort((a, b) => a.sort_order - b.sort_order);
  };

  const handleDragOver = (e: React.DragEvent, folderId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverFolderId(folderId);
  };

  const handleDragLeave = () => {
    setDragOverFolderId(null);
  };

  const handleDrop = (e: React.DragEvent, folderId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverFolderId(null);
    const mediaData = e.dataTransfer.getData('application/media-ids');
    if (mediaData) {
      const mediaIds = JSON.parse(mediaData);
      onDropMediaOnFolder(folderId, mediaIds);
    }
  };

  const renderFolder = (folder: MediaFolder, depth: number = 0) => {
    const children = getChildFolders(folder.id);
    const isExpanded = expandedFolders.has(folder.id);
    const isSelected = selectedFolderId === folder.id && !selectedCollection;
    const isDragOver = dragOverFolderId === folder.id;
    const count = mediaCountByFolder[folder.id] || 0;

    return (
      <div key={folder.id}>
        <div
          className={cn(
            'group flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-sm cursor-pointer transition-all',
            isSelected ? 'bg-primary/15 text-primary' : 'hover:bg-muted/50 text-muted-foreground hover:text-foreground',
            isDragOver && 'ring-2 ring-primary bg-primary/10'
          )}
          style={{ paddingLeft: `${8 + depth * 16}px` }}
          onClick={() => { onSelectFolder(folder.id); onSelectCollection(null); }}
          onDragOver={(e) => handleDragOver(e, folder.id)}
          onDragLeave={handleDragLeave}
          onDrop={(e) => handleDrop(e, folder.id)}
        >
          {children.length > 0 ? (
            <button onClick={(e) => { e.stopPropagation(); toggleExpand(folder.id); }} className="p-0.5">
              {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            </button>
          ) : (
            <span className="w-4" />
          )}
          
          {isExpanded && children.length > 0 ? (
            <FolderOpen className="h-3.5 w-3.5 text-primary/70" />
          ) : (
            <Folder className="h-3.5 w-3.5" />
          )}
          
          {editingId === folder.id ? (
            <div className="flex-1 flex gap-1" onClick={(e) => e.stopPropagation()}>
              <input
                value={editingName}
                onChange={(e) => setEditingName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleRename(folder.id); if (e.key === 'Escape') setEditingId(null); }}
                className="flex-1 px-1 py-0.5 text-xs bg-muted rounded border border-border focus:outline-none focus:ring-1 focus:ring-primary"
                autoFocus
              />
              <button onClick={() => handleRename(folder.id)} className="p-0.5 text-primary"><Check className="h-3 w-3" /></button>
              <button onClick={() => setEditingId(null)} className="p-0.5"><X className="h-3 w-3" /></button>
            </div>
          ) : (
            <>
              <span className="flex-1 truncate text-xs" title={folder.name}>{folder.name}</span>
              <span className="text-[10px] text-muted-foreground">{count}</span>
              {isAuthenticated && isSelected && (isSuperAdmin || !isUploaderOnly || (currentUserId && folder.user_id === currentUserId)) && (
                <div className="flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button 
                    onClick={(e) => { e.stopPropagation(); setCreatingIn(folder.id); setNewFolderName(''); }}
                    className="p-0.5 hover:bg-muted rounded" title="Add subfolder"
                  >
                    <FolderPlus className="h-3 w-3" />
                  </button>
                  <button 
                    onClick={(e) => { e.stopPropagation(); setEditingId(folder.id); setEditingName(folder.name); }}
                    className="p-0.5 hover:bg-muted rounded" title="Rename"
                  >
                    <Edit2 className="h-3 w-3" />
                  </button>
                  <button 
                    onClick={(e) => { e.stopPropagation(); setPendingDeleteFolder(folder); }}
                    className="p-0.5 hover:bg-destructive/20 hover:text-destructive rounded" title="Delete"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
        
        {isExpanded && children.map(child => renderFolder(child, depth + 1))}
        
        {creatingIn === folder.id && (
          <div className="flex gap-1 px-2 py-1" style={{ paddingLeft: `${24 + depth * 16}px` }}>
            <input
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleCreateFolder(); if (e.key === 'Escape') setCreatingIn(undefined); }}
              placeholder="Folder name..."
              className="flex-1 px-1.5 py-0.5 text-xs bg-muted rounded border border-border focus:outline-none focus:ring-1 focus:ring-primary"
              autoFocus
            />
            <button onClick={handleCreateFolder} className="p-0.5 text-primary"><Check className="h-3 w-3" /></button>
            <button onClick={() => setCreatingIn(undefined)} className="p-0.5"><X className="h-3 w-3" /></button>
          </div>
        )}
      </div>
    );
  };

  const smartCollections: { id: SmartCollection; label: string; icon: React.ReactNode; count: number }[] = [
    { id: 'all', label: 'All Media', icon: <Sparkles className="h-3.5 w-3.5" />, count: totalMedia },
    { id: 'images', label: 'All Images', icon: <Image className="h-3.5 w-3.5" />, count: imageCount },
    { id: 'videos', label: 'All Videos', icon: <Video className="h-3.5 w-3.5" />, count: videoCount },
    { id: 'documents', label: 'Documents', icon: <FileText className="h-3.5 w-3.5" />, count: documentCount },
    { id: 'recent-7', label: 'Last 7 Days', icon: <Clock className="h-3.5 w-3.5" />, count: recentCount },
    { id: 'untagged', label: 'Untagged', icon: <Tag className="h-3.5 w-3.5" />, count: untaggedCount },
    { id: 'linked', label: 'Linked to Topics', icon: <Link2 className="h-3.5 w-3.5" />, count: linkedCount },
    { id: 'unlinked', label: 'Unlinked Media', icon: <Unlink2 className="h-3.5 w-3.5" />, count: unlinkedCount },
  ];

  return (
    <aside className="w-52 glass-panel border-r border-border/50 flex flex-col overflow-hidden">
      {/* Smart Collections */}
      <div className="p-2 border-b border-border/50">
        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-2 mb-1">Smart Collections</h3>
        <div className="space-y-0.5">
          {smartCollections.map(sc => (
            <button
              key={sc.id}
              onClick={() => { onSelectCollection(sc.id); onSelectFolder(null); }}
              className={cn(
                'w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs transition-colors',
                selectedCollection === sc.id ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
              )}
            >
              {sc.icon}
              <span className="flex-1 text-left truncate" title={sc.label}>{sc.label}</span>
              <span className="text-[10px]">{sc.count}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Folder Tree */}
      <div className="flex-1 overflow-y-auto scrollbar-thin p-2">
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-2">Folders</h3>
          {isAuthenticated && (
            <button 
              onClick={() => { setCreatingIn(null); setNewFolderName(''); }}
              className="p-1 hover:bg-muted rounded transition-colors" title="New folder"
            >
              <Plus className="h-3 w-3" />
            </button>
          )}
        </div>
        
        {/* Root-level new folder input */}
        {creatingIn === null && (
          <div className="flex gap-1 px-2 py-1 mb-1">
            <input
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleCreateFolder(); if (e.key === 'Escape') setCreatingIn(undefined); }}
              placeholder="Folder name..."
              className="flex-1 px-1.5 py-0.5 text-xs bg-muted rounded border border-border focus:outline-none focus:ring-1 focus:ring-primary"
              autoFocus
            />
            <button onClick={handleCreateFolder} className="p-0.5 text-primary"><Check className="h-3 w-3" /></button>
            <button onClick={() => setCreatingIn(undefined)} className="p-0.5"><X className="h-3 w-3" /></button>
          </div>
        )}
        
        {getChildFolders(null).map(folder => renderFolder(folder))}
        
        {folders.length === 0 && creatingIn === undefined && (
          <p className="text-[10px] text-muted-foreground text-center py-4">No folders yet</p>
        )}
      </div>
      <ConfirmDialog
        open={!!pendingDeleteFolder}
        onOpenChange={(open) => !open && setPendingDeleteFolder(null)}
        description={`Delete folder "${pendingDeleteFolder?.name}"?`}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={() => { if (pendingDeleteFolder) { onDeleteFolder(pendingDeleteFolder.id); setPendingDeleteFolder(null); } }}
      />
    </aside>
  );
}
