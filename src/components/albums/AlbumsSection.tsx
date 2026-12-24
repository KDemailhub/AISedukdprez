import { useState } from 'react';
import { Album } from '@/hooks/useAlbums';
import { useAlbums } from '@/hooks/useAlbums';
import { useMedia } from '@/hooks/useMedia';
import { useLicense } from '@/contexts/LicenseContext';
import { AlbumCard } from './AlbumCard';
import { AlbumDetailView } from './AlbumDetailView';
import { CreateAlbumDialog } from './CreateAlbumDialog';
import { AddMediaToAlbumDialog } from './AddMediaToAlbumDialog';
import { Button } from '@/components/ui/button';
import { Plus, Folder, Trash2, X, CheckSquare, Square } from 'lucide-react';
import { useToastContext } from '@/hooks/useToast.tsx';
import { ConfirmDialog, usePasswordPrompt, PasswordDialog } from '@/components/ui/confirm-dialog';

interface AlbumsSectionProps {
  canEdit?: boolean;
  canReorder?: boolean;
  onDownloadAlbum?: (albumId: string, albumName: string) => Promise<void>;
  isDownloading?: boolean;
}

export function AlbumsSection({ 
  canEdit = false, 
  canReorder = false,
  onDownloadAlbum, 
  isDownloading = false 
}: AlbumsSectionProps) {
  const { 
    albums, 
    loading, 
    createAlbum, 
    updateAlbum, 
    deleteAlbum, 
    duplicateAlbum,
    bulkDeleteAlbums,
    addMediaToAlbum,
    getAlbumMedia 
  } = useAlbums();
  const { mediaItems } = useMedia();
  const { verifyPassword, canManageMediaContent, readOnlyReason } = useLicense();
  const { addToast } = useToastContext();
  
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [editingAlbum, setEditingAlbum] = useState<Album | null>(null);
  const [addMediaDialogOpen, setAddMediaDialogOpen] = useState(false);
  const [existingMediaIds, setExistingMediaIds] = useState<string[]>([]);
  const [selectedAlbumIds, setSelectedAlbumIds] = useState<Set<string>>(new Set());
  const [albumPasswordDialog, setAlbumPasswordDialog] = useState<{open: boolean; description: string}>({open: false, description: ''});

  /** Albums shared from another tenant are read-only, mirroring can_write_tenant. */
  const canEditAlbum = (album?: { admin_name?: string | null } | null) =>
    canEdit && canManageMediaContent((album as any)?.admin_name ?? null);
  const albumReadOnlyReason = (album?: { admin_name?: string | null } | null) =>
    readOnlyReason((album as any)?.admin_name ?? null, 'media');

  const toggleAlbumSelect = (albumId: string) => {
    setSelectedAlbumIds(prev => {
      const next = new Set(prev);
      next.has(albumId) ? next.delete(albumId) : next.add(albumId);
      return next;
    });
  };

  const selectAllAlbums = () => setSelectedAlbumIds(new Set(albums.filter(canEditAlbum).map(a => a.id)));
  const deselectAllAlbums = () => setSelectedAlbumIds(new Set());

  const handleBulkDeleteAlbums = async () => {
    if (selectedAlbumIds.size === 0) return;
    setAlbumPasswordDialog({open: true, description: `Enter your Access Code (or type DELETE if no code is set) to delete ${selectedAlbumIds.size} album(s):`});
  };

  const handleAlbumPasswordConfirm = async (password: string) => {
    setAlbumPasswordDialog({open: false, description: ''});
    if (!(await verifyPassword(password))) {
      addToast('Incorrect Access Code — deletion denied', 'error');
      return;
    }
    try {
      const count = selectedAlbumIds.size;
      const deletable = Array.from(selectedAlbumIds).filter(id => canEditAlbum(albums.find(a => a.id === id)));
      if (deletable.length === 0) {
        addToast('Those albums are shared read-only — nothing was deleted', 'error');
        return;
      }
      await bulkDeleteAlbums(deletable);
      setSelectedAlbumIds(new Set());
      addToast(`Deleted ${count} album(s)`, 'success');
    } catch {
      addToast('Failed to delete albums', 'error');
    }
  };

  const handleCreateAlbum = async (name: string, description: string) => {
    try {
      await createAlbum(name, description);
      addToast('Album created', 'success');
    } catch (err: any) {
      console.error('handleCreateAlbum error:', err);
      addToast(err?.message || 'Failed to create album', 'error');
    }
  };

  const handleEditAlbum = async (name: string, description: string) => {
    if (!editingAlbum) return;
    try {
      await updateAlbum(editingAlbum.id, { name, description });
      addToast('Album updated', 'success');
      setEditingAlbum(null);
    } catch {
      addToast('Failed to update album', 'error');
    }
  };

  const [pendingDeleteAlbum, setPendingDeleteAlbum] = useState<Album | null>(null);

  const handleDeleteAlbum = async (album: Album) => {
    setPendingDeleteAlbum(album);
  };

  const confirmDeleteAlbum = async () => {
    if (!pendingDeleteAlbum) return;
    try {
      await deleteAlbum(pendingDeleteAlbum.id);
      addToast('Album deleted', 'success');
    } catch {
      addToast('Failed to delete album', 'error');
    }
    setPendingDeleteAlbum(null);
  };

  const handleDuplicateAlbum = async (album: Album) => {
    try {
      await duplicateAlbum(album.id);
      addToast('Album duplicated', 'success');
    } catch {
      addToast('Failed to duplicate album', 'error');
    }
  };

  const handleOpenAddMedia = async () => {
    if (!selectedAlbum) return;
    const albumMedia = await getAlbumMedia(selectedAlbum.id);
    setExistingMediaIds(albumMedia.map(m => m.id));
    setAddMediaDialogOpen(true);
  };

  const handleAddMediaToAlbum = async (mediaIds: string[]) => {
    if (!selectedAlbum) return;
    try {
      await addMediaToAlbum(selectedAlbum.id, mediaIds);
      addToast(`Added ${mediaIds.length} item(s) to album`, 'success');
    } catch {
      addToast('Failed to add media', 'error');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-32">
        <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (selectedAlbum) {
    return (
      <>
        <AlbumDetailView
          album={selectedAlbum}
          onBack={() => setSelectedAlbum(null)}
          onAddMedia={handleOpenAddMedia}
          canEdit={canEdit}
          canReorder={canReorder}
        />
        <AddMediaToAlbumDialog
          open={addMediaDialogOpen}
          onOpenChange={setAddMediaDialogOpen}
          mediaItems={mediaItems}
          existingMediaIds={existingMediaIds}
          onSubmit={handleAddMediaToAlbum}
        />
      </>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Folder className="h-5 w-5 text-primary" />
          <h2 className="text-lg font-semibold">Albums</h2>
          <span className="text-sm text-muted-foreground">({albums.length})</span>
        </div>
        
        {canEdit && (
          <Button size="sm" onClick={() => setCreateDialogOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Create Album
          </Button>
        )}
      </div>

      {/* Bulk selection bar */}
      {canEdit && albums.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4 px-3 py-2 rounded-lg bg-muted/50 border border-border/50">
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              onClick={selectedAlbumIds.size === albums.length ? deselectAllAlbums : selectAllAlbums}
              className="flex items-center gap-1.5 sm:gap-2 text-sm hover:text-primary transition-colors min-h-[44px] sm:min-h-0"
            >
              {selectedAlbumIds.size === albums.length && albums.length > 0 ? (
                <CheckSquare className="h-4 w-4" />
              ) : (
                <Square className="h-4 w-4" />
              )}
              <span className="hidden sm:inline">{selectedAlbumIds.size === albums.length && albums.length > 0 ? 'Deselect All' : 'Select All'}</span>
            </button>
            {selectedAlbumIds.size > 0 && (
              <span className="text-xs sm:text-sm text-muted-foreground">
                {selectedAlbumIds.size}/{albums.length}
              </span>
            )}
          </div>
          {selectedAlbumIds.size > 0 && (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                onClick={handleBulkDeleteAlbums}
                className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg bg-destructive/10 hover:bg-destructive/20 text-destructive text-sm transition-colors min-h-[44px] sm:min-h-0"
              >
                <Trash2 className="h-4 w-4" />
                <span className="hidden sm:inline">Delete Selected</span>
              </button>
              <button
                onClick={deselectAllAlbums}
                className="p-1.5 hover:bg-muted rounded transition-colors min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center"
                title="Clear selection"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Albums grid */}
      {albums.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
          <Folder className="h-12 w-12 mb-3 opacity-30" />
          <p>No albums yet</p>
          {canEdit && (
            <Button 
              variant="outline" 
              className="mt-4"
              onClick={() => setCreateDialogOpen(true)}
            >
              <Plus className="h-4 w-4 mr-2" />
              Create Your First Album
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
          {albums.map((album) => (
            <AlbumCard
              key={album.id}
              album={album}
              onOpen={() => setSelectedAlbum(album)}
              onEdit={canEditAlbum(album) ? () => setEditingAlbum(album) : undefined}
              /* Duplicating writes a NEW album into the user's own tenant. */
              onDuplicate={canEdit ? () => handleDuplicateAlbum(album) : undefined}
              onDelete={canEditAlbum(album) ? () => handleDeleteAlbum(album) : undefined}
              onDownload={onDownloadAlbum ? () => onDownloadAlbum(album.id, album.name) : undefined}
              canEdit={canEditAlbum(album)}
              readOnlyReason={albumReadOnlyReason(album)}
              isDownloading={isDownloading}
              isSelected={selectedAlbumIds.has(album.id)}
              onToggleSelect={() => toggleAlbumSelect(album.id)}
            />
          ))}
        </div>
      )}

      <CreateAlbumDialog
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        onSubmit={handleCreateAlbum}
        mode="create"
      />

      {editingAlbum && (
        <CreateAlbumDialog
          open={!!editingAlbum}
          onOpenChange={(open) => !open && setEditingAlbum(null)}
          onSubmit={handleEditAlbum}
          initialName={editingAlbum.name}
          initialDescription={editingAlbum.description}
          mode="edit"
        />
      )}
      <ConfirmDialog
        open={!!pendingDeleteAlbum}
        onOpenChange={(open) => !open && setPendingDeleteAlbum(null)}
        description={`Delete album "${pendingDeleteAlbum?.name}"?`}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={confirmDeleteAlbum}
      />
      <PasswordDialog
        open={albumPasswordDialog.open}
        onOpenChange={(isOpen) => { if (!isOpen) setAlbumPasswordDialog({open: false, description: ''}); }}
        description={albumPasswordDialog.description}
        onConfirm={handleAlbumPasswordConfirm}
        variant="destructive"
        confirmLabel="Delete"
      />
    </div>
  );
}
