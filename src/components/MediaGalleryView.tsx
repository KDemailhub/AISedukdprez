import { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, Images, X, Folder, Play, Filter } from 'lucide-react';
import { PageHeader } from '@/components/ui/page-shell';
import { useMedia, MediaItem } from '@/hooks/useMedia';
import { useAlbums, Album } from '@/hooks/useAlbums';
import { useLicense } from '@/contexts/LicenseContext';
import { MediaExpandedView } from '@/components/media/MediaExpandedView';
import { AlbumSlideshow } from '@/components/albums/AlbumSlideshow';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SearchModeToggle } from '@/components/ui/search-mode-toggle';
import { matchesSearch, SearchMode } from '@/lib/searchUtils';
import { cn } from '@/lib/utils';
import { useWorkspaceUserId } from '@/hooks/useWorkspaceUserId';
import { useCompactLayout } from '@/hooks/use-mobile';
import {
  Sheet,
  SheetContent,
  SheetTitle,
} from '@/components/ui/sheet';
import { shouldIgnoreShortcut } from '@/lib/keyboard';

export function MediaGalleryView() {
  const { mediaItems, allTags, loading: mediaLoading } = useMedia();
  const { albums, loading: albumsLoading, getAlbumMedia } = useAlbums();
  const { isUploaderOnly, isSuperAdmin, adminName } = useLicense();
  const { userId: workspaceUserId } = useWorkspaceUserId();
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get('q') || '');
  const [searchMode, setSearchMode] = useState<SearchMode>(() => (searchParams.get('mode') as SearchMode) || 'partial');
  const [selectedTags, setSelectedTags] = useState<string[]>(() => {
    const t = searchParams.get('tags');
    return t ? t.split(',').filter(Boolean) : [];
  });
  const [expandedMedia, setExpandedMedia] = useState<MediaItem | null>(null);
  const [expandedIndex, setExpandedIndex] = useState<number>(-1);
  const [activeTab, setActiveTab] = useState<'media' | 'albums'>(() => (searchParams.get('tab') as 'media' | 'albums') || 'media');
  const [slideshowAlbum, setSlideshowAlbum] = useState<Album | null>(null);
  const [slideshowMedia, setSlideshowMedia] = useState<MediaItem[]>([]);
  const [mobileTagsOpen, setMobileTagsOpen] = useState(false);
  const isMobile = useCompactLayout();
  const loading = mediaLoading || albumsLoading;

  // Two-way sync of filter state with URL search params
  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    const set = (key: string, val: string) => { val ? next.set(key, val) : next.delete(key); };
    set('q', searchQuery.trim());
    set('tags', selectedTags.join(','));
    set('mode', searchMode === 'partial' ? '' : searchMode);
    set('tab', activeTab === 'media' ? '' : activeTab);
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [searchQuery, selectedTags, searchMode, activeTab, searchParams, setSearchParams]);


  // Filter media based on search, tag selection, and uploader isolation
  const filteredMedia = useMemo(() => {
    let items = isUploaderOnly ? mediaItems.filter(m => m.user_id === workspaceUserId) : mediaItems;

    if (selectedTags.length > 0) {
      items = items.filter(item => selectedTags.every(tag => item.tags?.includes(tag)));
    }

    if (searchQuery.trim()) {
      items = items.filter(item => 
        matchesSearch(searchQuery, {
          mode: searchMode,
          fields: [
            item.display_name,
            item.name,
            ...(item.tags || [])
          ]
        })
      );
    }

    return items;
  }, [mediaItems, selectedTags, searchQuery, searchMode]);

  // Filter albums based on search
  const filteredAlbums = useMemo(() => {
    if (!searchQuery.trim()) return albums;
    return albums.filter(album => 
      matchesSearch(searchQuery, {
        mode: searchMode,
        fields: [album.name, album.description || '']
      })
    );
  }, [albums, searchQuery, searchMode]);

  // Handle keyboard navigation
  useEffect(() => {
    if (!expandedMedia) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (shouldIgnoreShortcut(e)) return;
      if (e.key === 'ArrowLeft') {
        handlePrevious();
      } else if (e.key === 'ArrowRight') {
        handleNext();
      } else if (e.key === 'Escape') {
        setExpandedMedia(null);
        setExpandedIndex(-1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [expandedMedia, expandedIndex, filteredMedia]);

  const handleMediaClick = useCallback((media: MediaItem, index: number) => {
    setExpandedMedia(media);
    setExpandedIndex(index);
  }, []);

  const handlePrevious = useCallback(() => {
    if (expandedIndex > 0) {
      const newIndex = expandedIndex - 1;
      setExpandedIndex(newIndex);
      setExpandedMedia(filteredMedia[newIndex]);
    }
  }, [expandedIndex, filteredMedia]);

  const handleNext = useCallback(() => {
    if (expandedIndex < filteredMedia.length - 1) {
      const newIndex = expandedIndex + 1;
      setExpandedIndex(newIndex);
      setExpandedMedia(filteredMedia[newIndex]);
    }
  }, [expandedIndex, filteredMedia]);

  const handleCloseExpanded = useCallback(() => {
    setExpandedMedia(null);
    setExpandedIndex(-1);
  }, []);

  const handleTagClick = useCallback((tag: string, e?: React.MouseEvent) => {
    if (e && (e.ctrlKey || e.metaKey)) {
      setSelectedTags(prev => 
        prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
      );
    } else {
      setSelectedTags(prev => 
        prev.length === 1 && prev[0] === tag ? [] : [tag]
      );
    }
    if (isMobile) setMobileTagsOpen(false);
  }, [isMobile]);

  const clearFilters = useCallback(() => {
    setSearchQuery('');
    setSelectedTags([]);
  }, []);

  // Open album slideshow
  const handleOpenAlbumSlideshow = useCallback(async (album: Album) => {
    const albumMedia = await getAlbumMedia(album.id);
    if (albumMedia.length === 0) {
      return;
    }
    setSlideshowMedia(albumMedia);
    setSlideshowAlbum(album);
  }, [getAlbumMedia]);

  const handleCloseSlideshow = useCallback(() => {
    setSlideshowAlbum(null);
    setSlideshowMedia([]);
  }, []);

  if (loading) {
    return (
      <div className="h-full p-4 sm:p-6 space-y-5 animate-pulse">
        <div className="flex items-center gap-3">
          <div className="h-10 flex-1 max-w-md bg-muted squircle-sm" />
          <div className="h-10 w-24 bg-muted/70 squircle-sm" />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-4">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="aspect-square bg-muted/60 squircle border border-border/40" />
          ))}
        </div>
      </div>
    );
  }

  // Tag sidebar content (shared between desktop panel and mobile Sheet)
  const tagSidebarContent = (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-border">
        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
          <Images className="h-4 w-4" />
          <span>Filter by Tag</span>
        </div>
      </div>
      <ScrollArea className="flex-1">
        <div className="p-2 space-y-1">
          {allTags.length === 0 ? (
            <p className="text-sm text-muted-foreground p-2">No tags available</p>
          ) : (
            allTags.map((tag) => (
              <button
                key={tag}
                onClick={(e) => handleTagClick(tag, e)}
                className={cn(
                  'w-full text-left px-3 py-2 rounded-md text-sm transition-colors min-h-[44px]',
                  selectedTags.includes(tag)
                    ? 'bg-primary text-primary-foreground'
                    : 'hover:bg-muted text-foreground'
                )}
              >
                {tag}
              </button>
            ))
          )}
        </div>
      </ScrollArea>
      {selectedTags.length > 0 && (
        <div className="p-3 border-t border-border">
          <div className="text-xs text-muted-foreground mb-2">
            {selectedTags.length} tag{selectedTags.length !== 1 ? 's' : ''} selected
            {!isMobile && <span className="ml-1 opacity-60">(Ctrl+Click to multi-select)</span>}
          </div>
          <button
            onClick={clearFilters}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-sm rounded-md bg-muted hover:bg-muted/80 transition-colors min-h-[44px]"
          >
            <X className="h-4 w-4" />
            Clear Filter
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left Sidebar - Tags (desktop only) */}
      {!isMobile && (
        <div className="w-64 border-r border-border bg-card/50 flex flex-col">
          {tagSidebarContent}
        </div>
      )}

      {/* Mobile Tags Sheet */}
      {isMobile && (
        <Sheet open={mobileTagsOpen} onOpenChange={setMobileTagsOpen}>
          <SheetContent side="left" className="w-[280px] p-0">
            <SheetTitle className="sr-only">Filter by tags</SheetTitle>
            {tagSidebarContent}
          </SheetContent>
        </Sheet>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Page header + search */}
        <div className="p-3 sm:p-4 border-b border-border bg-card/30">
          <PageHeader
            icon={Images}
            title="Media Gallery"
            subtitle="Browse media and albums"
            count={activeTab === 'media' ? filteredMedia.length : filteredAlbums.length}
            className="mb-3"
          />
          <div className={cn("flex items-center gap-2", isMobile ? "w-full" : "max-w-md")}>

            {/* Mobile: Filter button */}
            {isMobile && (
              <button
                onClick={() => setMobileTagsOpen(true)}
                className={cn(
                  "p-2 rounded-lg border border-border/50 hover:bg-muted transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center flex-shrink-0",
                  selectedTags.length > 0 && "bg-primary/20 border-primary/50"
                )}
                title="Filter by tags"
              >
                <Filter className="h-4 w-4" />
                {selectedTags.length > 0 && (
                  <span className="ml-1 text-xs font-bold text-primary">{selectedTags.length}</span>
                )}
              </button>
            )}
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                type="text"
                placeholder="Search by name or tag..."
                aria-label="Search media"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
            </div>
            <SearchModeToggle mode={searchMode} onModeChange={setSearchMode} />
          </div>
          {(searchQuery || selectedTags.length > 0) && (
            <div className="mt-2 flex items-center gap-2 text-sm text-muted-foreground flex-wrap">
              <span>
                Showing {activeTab === 'media' ? filteredMedia.length : filteredAlbums.length} of {activeTab === 'media' ? mediaItems.length : albums.length} {activeTab === 'media' ? 'items' : 'albums'}
              </span>
              {selectedTags.map(tag => (
                <span key={tag} className="px-2 py-0.5 bg-primary/20 text-primary rounded-full text-xs">
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Tabs for Media and Albums */}
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'media' | 'albums')} className="flex-1 flex flex-col overflow-hidden">
          <div className="border-b border-border px-4">
            <TabsList className="bg-transparent">
              <TabsTrigger value="media" className="data-[state=active]:bg-muted tabular-nums">
                <Images className="h-4 w-4 mr-2" />
                Media ({filteredMedia.length})
              </TabsTrigger>
              {!isUploaderOnly && (
                <TabsTrigger value="albums" className="data-[state=active]:bg-muted tabular-nums">
                  <Folder className="h-4 w-4 mr-2" />
                  Albums ({filteredAlbums.length})
                </TabsTrigger>
              )}
            </TabsList>
          </div>

          {/* Media Tab */}
          <TabsContent value="media" className="flex-1 overflow-hidden mt-0">
            <ScrollArea className="h-full">
              <div className="p-3 sm:p-4">
                {filteredMedia.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
                    <Images className="h-16 w-16 mb-4 opacity-30" />
                    <p className="text-lg">No media found</p>
                    {(searchQuery || selectedTags.length > 0) && (
                      <button
                        onClick={clearFilters}
                        className="mt-2 text-sm text-primary hover:underline"
                      >
                        Clear filters
                      </button>
                    )}
                  </div>
                ) : (
                  <div className={cn("grid gap-3 sm:gap-4", "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6")}>
                    {filteredMedia.map((media, index) => (
                      <button
                        key={media.id}
                        onClick={() => handleMediaClick(media, index)}
                        className="group relative aspect-square squircle tap-press overflow-hidden bg-muted border border-border hover:border-primary hover:ring-2 hover:ring-primary/50"
                      >
                        {media.type === 'image' ? (
                          <img
                            src={media.url}
                            alt={media.display_name}
                            className="w-full h-full object-cover"
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={(e) => { e.currentTarget.style.display = 'none'; }}
                          />
                        ) : media.type === 'document' ? (
                          <div className="w-full h-full flex items-center justify-center bg-muted">
                            <span className="text-4xl">📄</span>
                          </div>
                        ) : (
                          <div className="relative w-full h-full">
                            <video
                              src={media.url}
                              className="w-full h-full object-cover"
                              preload="metadata"
                            />
                            <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                              <div className="w-12 h-12 rounded-full bg-white/90 flex items-center justify-center">
                                <div className="w-0 h-0 border-t-[8px] border-t-transparent border-l-[14px] border-l-primary border-b-[8px] border-b-transparent ml-1" />
                              </div>
                            </div>
                          </div>
                        )}
                        {/* Hover overlay with name */}
                        <div className={cn(
                          "absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/70 to-transparent transition-opacity",
                          isMobile ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                        )}>
                          <p className="text-xs text-white truncate">{media.display_name}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </ScrollArea>
          </TabsContent>

          {/* Albums Tab */}
          <TabsContent value="albums" className="flex-1 overflow-hidden mt-0">
            <ScrollArea className="h-full">
              <div className="p-3 sm:p-4">
                {filteredAlbums.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
                    <Folder className="h-16 w-16 mb-4 opacity-30" />
                    <p className="text-lg">No albums found</p>
                    {searchQuery && (
                      <button
                        onClick={clearFilters}
                        className="mt-2 text-sm text-primary hover:underline"
                      >
                        Clear filters
                      </button>
                    )}
                  </div>
                ) : (
                  <div className={cn("grid gap-3 sm:gap-4", "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6")}>
                    {filteredAlbums.map((album) => (
                      <button
                        key={album.id}
                        onClick={() => handleOpenAlbumSlideshow(album)}
                        className="group relative aspect-square squircle tap-press overflow-hidden bg-muted border border-border hover:border-primary hover:ring-2 hover:ring-primary/50 text-left"
                      >
                        {album.cover_url ? (
                          <img
                            src={album.cover_url}
                            alt={album.name}
                            className="absolute inset-0 w-full h-full object-cover"
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={(e) => { e.currentTarget.style.display = 'none'; }}
                          />
                        ) : (
                          <div className="absolute inset-0 bg-gradient-to-br from-primary/20 to-primary/5 flex items-center justify-center">
                            <Folder className="h-16 w-16 text-primary/40" />
                          </div>
                        )}
                        
                        {/* Play button overlay */}
                        <div className={cn(
                          "absolute inset-0 flex items-center justify-center transition-opacity bg-black/30",
                          isMobile ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                        )}>
                          <div className="w-14 h-14 rounded-full bg-white/90 shadow-[var(--shadow-elevated)] flex items-center justify-center">
                            <Play className="h-6 w-6 text-primary optical-play" />
                          </div>
                        </div>
                        
                        {/* Album info overlay */}
                        <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/80 to-transparent">
                          <p className="text-sm font-medium text-white truncate">{album.name}</p>
                          <p className="text-xs text-white/70 tabular-nums">{album.media_count || 0} items</p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </ScrollArea>
          </TabsContent>
        </Tabs>
      </div>

      {/* Expanded View Overlay */}
      {expandedMedia && (
        <MediaExpandedView
          media={expandedMedia}
          onClose={handleCloseExpanded}
          onPrevious={handlePrevious}
          onNext={handleNext}
          hasPrevious={expandedIndex > 0}
          hasNext={expandedIndex < filteredMedia.length - 1}
          canDownload={isSuperAdmin || (expandedMedia.user_id === workspaceUserId || expandedMedia.tags?.includes(adminName || '__none__') === true)}
        />
      )}

      {/* Album Slideshow */}
      {slideshowAlbum && slideshowMedia.length > 0 && (
        <AlbumSlideshow
          albumName={slideshowAlbum.name}
          media={slideshowMedia}
          onClose={handleCloseSlideshow}
        />
      )}
    </div>
  );
}
