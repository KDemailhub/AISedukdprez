import { useState, useMemo, forwardRef } from 'react';
import { Upload, Tag, X, Plus, Loader2, Search, Folder, FolderPlus } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { SearchModeToggle } from '@/components/ui/search-mode-toggle';
import { matchesSearch, SearchMode } from '@/lib/searchUtils';
import { Checkbox } from '@/components/ui/checkbox';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Album } from '@/hooks/useAlbums';

export interface BulkUploadResult {
  files: File[];
  renamedFiles: File[];
  tags: string[];
  albumId?: string;
  newAlbumName?: string;
}

interface BulkUploadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  files: File[];
  onUpload: (result: BulkUploadResult) => Promise<void>;
  existingTags: string[];
  albums?: Album[];
  onCreateAlbum?: (name: string, description?: string) => Promise<Album>;
}

export const BulkUploadDialog = forwardRef<HTMLDivElement, BulkUploadDialogProps>(function BulkUploadDialog({
  open,
  onOpenChange,
  files,
  onUpload,
  existingTags,
  albums = [],
  onCreateAlbum,
}, ref) {
  const [prefixTag, setPrefixTag] = useState('');
  const [suffixTag, setSuffixTag] = useState('');
  const [additionalTags, setAdditionalTags] = useState<string[]>([]);
  const [newTag, setNewTag] = useState('');
  const [uploading, setUploading] = useState(false);
  const [tagSearch, setTagSearch] = useState('');
  const [tagSearchMode, setTagSearchMode] = useState<SearchMode>('partial');
  const [showTagDropdown, setShowTagDropdown] = useState(false);
  
  // Rename options
  const [enableRename, setEnableRename] = useState(false);
  const [baseFileName, setBaseFileName] = useState('');
  
  // Album options
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [createNewAlbum, setCreateNewAlbum] = useState(false);
  const [newAlbumName, setNewAlbumName] = useState('');
  const [albumSearch, setAlbumSearch] = useState('');

  // Filter existing tags based on search
  const filteredExistingTags = useMemo(() => {
    if (!tagSearch.trim()) return existingTags.filter(t => !additionalTags.includes(t));
    
    return existingTags.filter(tag => {
      if (additionalTags.includes(tag)) return false;
      return matchesSearch(tagSearch, { mode: tagSearchMode, fields: [tag] });
    });
  }, [existingTags, tagSearch, tagSearchMode, additionalTags]);

  // Filter albums based on search
  const filteredAlbums = useMemo(() => {
    if (!albumSearch.trim()) return albums;
    return albums.filter(album => 
      matchesSearch(albumSearch, { mode: 'partial', fields: [album.name, album.description || ''] })
    );
  }, [albums, albumSearch]);

  const handleAddTag = () => {
    const tag = newTag.trim().toLowerCase();
    if (tag && !additionalTags.includes(tag)) {
      setAdditionalTags([...additionalTags, tag]);
      setNewTag('');
    }
  };

  const handleRemoveTag = (tag: string) => {
    setAdditionalTags(additionalTags.filter(t => t !== tag));
  };

  const handleSelectExistingTag = (tag: string) => {
    if (!additionalTags.includes(tag)) {
      setAdditionalTags([...additionalTags, tag]);
      setTagSearch('');
      setShowTagDropdown(false);
    }
  };

  const buildTagsForFile = (): string[] => {
    const tags: string[] = [];
    
    // Add prefix tag if provided
    if (prefixTag.trim()) {
      tags.push(prefixTag.trim().toLowerCase());
    }
    
    // Add suffix tag if provided
    if (suffixTag.trim()) {
      tags.push(suffixTag.trim().toLowerCase());
    }
    
    // Add all additional tags
    additionalTags.forEach(tag => tags.push(tag));
    
    return [...new Set(tags)]; // Remove duplicates
  };

  // Generate renamed files if enabled
  const getRenamedFiles = (): File[] => {
    if (!enableRename || !baseFileName.trim()) {
      return files;
    }
    
    return files.map((file, index) => {
      const extension = file.name.split('.').pop() || '';
      const newName = `${baseFileName.trim()}_${(index + 1).toString().padStart(3, '0')}.${extension}`;
      // Create a new File object with the new name
      return new File([file], newName, { type: file.type, lastModified: file.lastModified });
    });
  };

  const handleUpload = async () => {
    setUploading(true);
    try {
      const allTags = buildTagsForFile();
      const renamedFiles = getRenamedFiles();
      
      await onUpload({
        files,
        renamedFiles,
        tags: allTags,
        albumId: selectedAlbumId || undefined,
        newAlbumName: createNewAlbum && newAlbumName.trim() ? newAlbumName.trim() : undefined,
      });
      
      onOpenChange(false);
      // Reset state
      setPrefixTag('');
      setSuffixTag('');
      setAdditionalTags([]);
      setTagSearch('');
      setEnableRename(false);
      setBaseFileName('');
      setSelectedAlbumId(null);
      setCreateNewAlbum(false);
      setNewAlbumName('');
    } finally {
      setUploading(false);
    }
  };

  const previewTags = buildTagsForFile();
  const previewRenamedFiles = enableRename && baseFileName.trim() 
    ? files.slice(0, 3).map((f, i) => {
        const ext = f.name.split('.').pop() || '';
        return `${baseFileName.trim()}_${(i + 1).toString().padStart(3, '0')}.${ext}`;
      })
    : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Upload className="h-5 w-5 text-primary" />
            Bulk Upload - {files.length} File{files.length !== 1 ? 's' : ''}
          </DialogTitle>
        </DialogHeader>

        <ScrollArea className="flex-1 pr-4">
          <div className="space-y-4 py-4">
            {/* File Preview */}
            <div className="bg-muted/50 rounded-lg p-3 max-h-24 overflow-y-auto">
              <div className="flex flex-wrap gap-1">
                {files.slice(0, 10).map((file, i) => (
                  <Badge key={i} variant="outline" className="text-xs">
                    {file.name.length > 30 ? file.name.slice(0, 30) + '...' : file.name}
                  </Badge>
                ))}
                {files.length > 10 && (
                  <Badge variant="secondary" className="text-xs">
                    +{files.length - 10} more
                  </Badge>
                )}
              </div>
            </div>

            {/* Optional Rename Section */}
            <div className="space-y-2 border border-border/50 rounded-lg p-3">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="enable-rename"
                  checked={enableRename}
                  onCheckedChange={(checked) => setEnableRename(checked === true)}
                />
                <Label htmlFor="enable-rename" className="text-sm font-medium cursor-pointer">
                  Rename files with sequential numbering
                </Label>
              </div>
              
              {enableRename && (
                <div className="mt-3 space-y-2">
                  <div>
                    <Label className="text-xs text-muted-foreground">Base filename</Label>
                    <Input
                      placeholder="e.g., vacation-photos"
                      value={baseFileName}
                      onChange={(e) => setBaseFileName(e.target.value)}
                      className="mt-1"
                    />
                  </div>
                  {previewRenamedFiles.length > 0 && (
                    <div className="bg-muted/30 rounded p-2">
                      <p className="text-[10px] text-muted-foreground mb-1">Preview:</p>
                      <div className="flex flex-wrap gap-1">
                        {previewRenamedFiles.map((name, i) => (
                          <Badge key={i} variant="outline" className="text-[10px]">{name}</Badge>
                        ))}
                        {files.length > 3 && (
                          <span className="text-[10px] text-muted-foreground">...</span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Album Selection — only show if user has album permissions */}
            {(onCreateAlbum || albums.length > 0) && (
            <div className="space-y-2 border border-border/50 rounded-lg p-3">
              <Label className="text-sm font-medium flex items-center gap-2">
                <Folder className="h-4 w-4" />
                Add to Album (optional)
              </Label>
              
              <div className="space-y-2">
                {/* Search existing albums */}
                {albums.length > 0 && !createNewAlbum && (
                  <>
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        placeholder="Search albums..."
                        value={albumSearch}
                        onChange={(e) => setAlbumSearch(e.target.value)}
                        className="pl-10"
                      />
                    </div>
                    <div className="max-h-24 overflow-y-auto border border-border rounded-lg bg-popover">
                      {filteredAlbums.map((album) => (
                        <button
                          key={album.id}
                          onClick={() => setSelectedAlbumId(selectedAlbumId === album.id ? null : album.id)}
                          className={`w-full px-3 py-1.5 text-left text-sm hover:bg-muted transition-colors flex items-center justify-between ${
                            selectedAlbumId === album.id ? 'bg-primary/10 text-primary' : ''
                          }`}
                        >
                          <span className="truncate">{album.name}</span>
                          {album.media_count !== undefined && (
                            <span className="text-[10px] text-muted-foreground">{album.media_count} items</span>
                          )}
                        </button>
                      ))}
                      {filteredAlbums.length === 0 && (
                        <p className="text-xs text-muted-foreground p-2">No albums found</p>
                      )}
                    </div>
                  </>
                )}
                
                {/* Create new album option */}
                <div className="flex items-center gap-2 pt-1">
                  <Checkbox
                    id="create-album"
                    checked={createNewAlbum}
                    onCheckedChange={(checked) => {
                      setCreateNewAlbum(checked === true);
                      if (checked) setSelectedAlbumId(null);
                    }}
                  />
                  <Label htmlFor="create-album" className="text-xs text-muted-foreground cursor-pointer flex items-center gap-1">
                    <FolderPlus className="h-3 w-3" />
                    Create new album
                  </Label>
                </div>
                
                {createNewAlbum && (
                  <Input
                    placeholder="New album name..."
                    value={newAlbumName}
                    onChange={(e) => setNewAlbumName(e.target.value)}
                    className="mt-1"
                  />
                )}
              </div>
            </div>
            )}

            {/* Tag Context Chips */}
            <div className="space-y-3">
              <Label className="text-sm font-medium flex items-center gap-2">
                <Tag className="h-4 w-4" />
                Context Tags (Applied to All Files)
              </Label>
              
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs text-muted-foreground">Prefix Tag</Label>
                  <Input
                    placeholder="e.g., patient-abc"
                    value={prefixTag}
                    onChange={(e) => setPrefixTag(e.target.value)}
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label className="text-xs text-muted-foreground">Suffix Tag</Label>
                  <Input
                    placeholder="e.g., pre-treatment"
                    value={suffixTag}
                    onChange={(e) => setSuffixTag(e.target.value)}
                    className="mt-1"
                  />
                </div>
              </div>
            </div>

            {/* Additional Tags with manual entry */}
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">Additional Tags (type to create)</Label>
              <div className="flex gap-2">
                <Input
                  placeholder="Add a new tag..."
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddTag()}
                  className="flex-1"
                />
                <Button size="sm" variant="outline" onClick={handleAddTag}>
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              
              {additionalTags.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-2">
                  {additionalTags.map((tag) => (
                    <Badge key={tag} variant="secondary" className="gap-1">
                      {tag}
                      <button onClick={() => handleRemoveTag(tag)}>
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            {/* Searchable Existing Tags */}
            {existingTags.length > 0 && (
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">Search & Select from Existing Tags</Label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search existing tags..."
                      value={tagSearch}
                      onChange={(e) => { setTagSearch(e.target.value); setShowTagDropdown(true); }}
                      onFocus={() => setShowTagDropdown(true)}
                      className="pl-10"
                    />
                  </div>
                  <SearchModeToggle mode={tagSearchMode} onModeChange={setTagSearchMode} />
                </div>
                
                {/* Tag dropdown/suggestions */}
                {showTagDropdown && filteredExistingTags.length > 0 && (
                  <div className="max-h-24 overflow-y-auto border border-border rounded-lg bg-popover shadow-sm">
                    {filteredExistingTags.slice(0, 20).map((tag) => (
                      <button
                        key={tag}
                        onClick={() => handleSelectExistingTag(tag)}
                        className="w-full px-3 py-1.5 text-left text-sm hover:bg-muted transition-colors flex items-center justify-between"
                      >
                        <span>{tag}</span>
                      </button>
                    ))}
                  </div>
                )}
                
                {showTagDropdown && tagSearch && filteredExistingTags.length === 0 && (
                  <p className="text-xs text-muted-foreground px-2">
                    No matching tags found. Type above to create a new tag.
                  </p>
                )}
              </div>
            )}

            {/* Preview Tags */}
            {previewTags.length > 0 && (
              <div className="bg-primary/10 rounded-lg p-3">
                <Label className="text-xs text-muted-foreground mb-2 block">Tags Preview</Label>
                <div className="flex flex-wrap gap-1">
                  {previewTags.map((tag) => (
                    <Badge key={tag} variant="default" className="text-xs">
                      {tag}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </div>
        </ScrollArea>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleUpload} disabled={uploading}>
            {uploading ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Uploading...
              </>
            ) : (
              <>
                <Upload className="h-4 w-4 mr-2" />
                Upload {files.length} File{files.length !== 1 ? 's' : ''}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
});
