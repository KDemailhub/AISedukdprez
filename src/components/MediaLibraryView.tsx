import { useCourses } from '@/hooks/useCourses';
import { isWriteRejected } from '@/lib/db/write';
import { useMediaWithActivity } from '@/hooks/useMediaWithActivity';
import { MediaItem } from '@/hooks/useMedia';
import { useFolders } from '@/hooks/useFolders';
import { SmartCollection } from '@/components/media/FolderTreePanel';
import { useWorkspaceUserId } from '@/hooks/useWorkspaceUserId';
import { PageHeader } from '@/components/ui/page-shell';


import { useLicense } from '@/contexts/LicenseContext';
import { useToastContext } from '@/hooks/useToast.tsx';
import { useHistoryContext } from '@/contexts/HistoryContext';
import { useState, useRef, useMemo, useCallback, useEffect } from 'react';
import { 
  Image, Video, Upload, Search, ChevronRight, ChevronDown, 
  BookOpen, FileText, Check, Edit2, X, Tag, Trash2, Unlink, Loader2,
  Filter, CheckSquare, Square, Folder, LayoutGrid, List,
  Columns2, Menu, FolderOpen
} from 'lucide-react';
import { useIsMobile, useCompactLayout } from '@/hooks/use-mobile';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { LibraryPanel } from './media/LibraryPanel';
import { TagPanel } from './media/TagPanel';
import { MediaSelectionBar } from './media/MediaSelectionBar';
import { BulkTagDialog } from './media/BulkTagDialog';
import { BulkUploadDialog, BulkUploadResult } from './media/BulkUploadDialog';
import { MediaExpandedView } from './media/MediaExpandedView';
import { MediaSortDropdown, SortOption } from './media/MediaSortDropdown';
import { SearchModeToggle } from './ui/search-mode-toggle';
import { matchesSearch, SearchMode } from '@/lib/searchUtils';
import { AlbumsSection } from './albums/AlbumsSection';
import { DeletedArchivesSection } from './media/DeletedArchivesSection';
import { PasswordDialog } from '@/components/ui/confirm-dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAlbums } from '@/hooks/useAlbums';
import { FolderTreePanel } from './media/FolderTreePanel';
import { MediaListView } from './media/MediaListView';
import { MediaComparisonView } from './media/MediaComparisonView';
import { MoveToFolderDialog } from './media/MoveToFolderDialog';
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { saveAs } from 'file-saver';
import { buildMediaZip } from '@/lib/mediaZip';
import { looksLikeModelName } from '@/lib/media/modelSniff';
import { ResilientMediaImage } from '@/components/media/ResilientMediaImage';
import { restoreViewPlace, saveViewPlace } from '@/lib/uxCraft';
import { HonestProgressBar, type HonestProgressState } from '@/components/ui/HonestProgressBar';

type ViewMode = 'grid' | 'list';

interface MediaLibraryPlace {
  searchQuery: string;
  searchMode: SearchMode;
  selectedFilterTags: string[];
  sortOption: SortOption;
  activeTab: 'media' | 'albums' | 'deleted';
  selectedFolderId: string | null;
  selectedCollection: SmartCollection | null;
  scrollTop: number;
}

const DEFAULT_LIBRARY_PLACE: MediaLibraryPlace = {
  searchQuery: '',
  searchMode: 'partial',
  selectedFilterTags: [],
  sortOption: 'date-desc',
  activeTab: 'media',
  selectedFolderId: null,
  selectedCollection: 'all',
  scrollTop: 0,
};

export function MediaLibraryView() {
  const { userId: workspaceUserId } = useWorkspaceUserId();
  const { courses } = useCourses();
  const { 
    mediaItems, 
    allTags,
    uploading,
    uploadMedia, 
    updateMediaDisplayName,
    deleteMedia,
    bulkDeleteMedia,
    addTag,
    removeTag,
    bulkAddTags,
    bulkRemoveTags,
    renameTagGlobally,
    deleteTagGlobally,
    linkMediaToTopic,
    unlinkMediaFromTopic,
    searchMedia,
    filterByTags,
    fetchMedia,
    deduplicateMedia,
    uploadMediaBlob,
    saveModelPoster,
  } = useMediaWithActivity();

  const { canManageMedia, canManageMediaContent, readOnlyReason, isLicenseValid, canEdit, canPresent, adminName, isUploaderOnly, isPresenterOnly, defaultAdminName, verifyPassword, isSuperAdmin } = useLicense();
  const { addToast } = useToastContext();
  const { 
    recordMediaRename, 
    recordMediaTag, 
    recordMediaUntag, 
    recordMediaLink, 
    recordMediaUnlink 
  } = useHistoryContext();
  
  // Folder system
  const {
    folders,
    folderItems,
    createFolder,
    renameFolder,
    deleteFolder,
    addMediaToFolder,
    moveMediaToFolder,
    copyMediaToFolder,
    removeMediaFromFolder,
    getMediaIdsInFolder,
    getFolderPath,
    getChildFolders,
  } = useFolders();
  
  // Creation (upload / new folder / new album) targets the user's OWN tenant,
  // so the null-owner form of the content check gates it.
  const hasMediaPermission = isLicenseValid && canManageMediaContent(null) && !isPresenterOnly;
  /**
   * Content-scoped: an item shared from another tenant is read-only even for a
   * media manager. Mirrors `can_write_tenant(auth.uid(), admin_name)`.
   */
  const canEditMediaItem = useCallback(
    (item?: MediaItem | { admin_name?: string | null } | null) =>
      isLicenseValid && !isPresenterOnly && canManageMediaContent((item as any)?.admin_name ?? null),
    [isLicenseValid, isPresenterOnly, canManageMediaContent],
  );
  const mediaReadOnlyReason = useCallback(
    (item?: MediaItem | { admin_name?: string | null } | null) =>
      readOnlyReason((item as any)?.admin_name ?? null, 'media'),
    [readOnlyReason],
  );
  const canReorderAlbums = isLicenseValid && (canEdit || canManageMedia) && !isPresenterOnly;
  
  // UI State — restore user's previous place (search, filters, folder, tab, scroll)
  const initialPlace = useMemo(() => restoreViewPlace<MediaLibraryPlace>('media-library', DEFAULT_LIBRARY_PLACE), []);
  const [expandedCourses, setExpandedCourses] = useState<Set<string>>(new Set());
  const [draggedMedia, setDraggedMedia] = useState<MediaItem | null>(null);
  const [draggedTag, setDraggedTag] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [searchQuery, setSearchQuery] = useState(initialPlace.searchQuery);
  const [searchMode, setSearchMode] = useState<SearchMode>(initialPlace.searchMode);
  const [selectedMedia, setSelectedMedia] = useState<MediaItem | null>(null);
  const [selectedMediaIds, setSelectedMediaIds] = useState<Set<string>>(new Set());
  const [newTag, setNewTag] = useState('');
  const [selectedFilterTags, setSelectedFilterTags] = useState<string[]>(initialPlace.selectedFilterTags);
  const [expandedView, setExpandedView] = useState<MediaItem | null>(null);
  const [bulkTagDialogOpen, setBulkTagDialogOpen] = useState(false);
  const [bulkUploadDialogOpen, setBulkUploadDialogOpen] = useState(false);
  const [pendingUploadFiles, setPendingUploadFiles] = useState<File[]>([]);
  const [isDownloading, setIsDownloading] = useState(false);
  const [progressState, setProgressState] = useState<HonestProgressState | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [sortOption, setSortOption] = useState<SortOption>(initialPlace.sortOption);
  const [activeTab, setActiveTab] = useState<'media' | 'albums' | 'deleted'>(initialPlace.activeTab);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaScrollRef = useRef<HTMLDivElement>(null);
  const scrollTopRef = useRef<number>(initialPlace.scrollTop);
  
  // New state for folders, collections, views
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(initialPlace.selectedFolderId);
  const [selectedCollection, setSelectedCollection] = useState<SmartCollection | null>(initialPlace.selectedCollection);

  // Restore scroll position once the grid mounts, and keep filters/scroll saved
  useEffect(() => {
    const el = mediaScrollRef.current;
    if (el && initialPlace.scrollTop > 0) {
      requestAnimationFrame(() => {
        el.scrollTop = initialPlace.scrollTop;
      });
    }
  }, [initialPlace.scrollTop]);

  useEffect(() => {
    saveViewPlace<MediaLibraryPlace>('media-library', {
      searchQuery,
      searchMode,
      selectedFilterTags,
      sortOption,
      activeTab,
      selectedFolderId,
      selectedCollection,
      scrollTop: scrollTopRef.current,
    });
  }, [searchQuery, searchMode, selectedFilterTags, sortOption, activeTab, selectedFolderId, selectedCollection]);
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try { return (localStorage.getItem('inkd-view-mode') as ViewMode) || 'grid'; } catch { return 'grid'; }
  });
  const [listSortColumn, setListSortColumn] = useState('date');
  const [listSortDirection, setListSortDirection] = useState<'asc' | 'desc'>('desc');
  const [moveToFolderOpen, setMoveToFolderOpen] = useState(false);
  const [copyToFolderOpen, setCopyToFolderOpen] = useState(false);
  const [comparisonItems, setComparisonItems] = useState<MediaItem[]>([]);
  const [showComparison, setShowComparison] = useState(false);
  const isMobile = useIsMobile();
  const compactNavigation = useCompactLayout();
  const [mobileTagsOpen, setMobileTagsOpen] = useState(false);
  const [mobileFoldersOpen, setMobileFoldersOpen] = useState(false);
  const [mobileCourseTreeOpen, setMobileCourseTreeOpen] = useState(false);
  const [mobileDetailsOpen, setMobileDetailsOpen] = useState(false);

  // For uploader-only: filter to show only own uploads
  const effectiveMediaItems = useMemo(() => {
    if (isUploaderOnly) {
      return mediaItems.filter(m => m.user_id === workspaceUserId);
    }
    return mediaItems;
  }, [mediaItems, isUploaderOnly, workspaceUserId]);

  // Auto-create user's main folder on first load (ALL users, not just uploaders)
  const userFolderCreated = useRef(false);
  const [autoFolderId, setAutoFolderId] = useState<string | null>(null);
  useEffect(() => {
    if (userFolderCreated.current || !isLicenseValid || !adminName) return;
    userFolderCreated.current = true;
    const folderName = isUploaderOnly
      ? ((defaultAdminName ? `${defaultAdminName}-uploads` : null) || adminName || 'uploads')
      : `${adminName}-uploads`;
    // Find ALL matching root folders and deduplicate
    const matchingFolders = folders.filter(f => f.name === folderName && !f.parent_id);
    if (matchingFolders.length > 1) {
      // Keep oldest, merge items from duplicates
      const [keep, ...dupes] = matchingFolders.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
      console.log(`[MediaLibrary] Dedup: merging ${dupes.length} duplicate folder(s) into ${keep.id}`);
      (async () => {
        for (const dupe of dupes) {
          const dupeItems = folderItems.filter(fi => fi.folder_id === dupe.id);
          if (dupeItems.length > 0) {
            await addMediaToFolder(keep.id, dupeItems.map(fi => fi.media_id)).catch(() => {});
          }
          await deleteFolder(dupe.id).catch(() => {});
        }
      })();
      setAutoFolderId(keep.id);
      if (isUploaderOnly) { setSelectedFolderId(keep.id); setSelectedCollection(null); }
    } else if (matchingFolders.length === 1) {
      setAutoFolderId(matchingFolders[0].id);
      if (isUploaderOnly) { setSelectedFolderId(matchingFolders[0].id); setSelectedCollection(null); }
    } else {
      createFolder(folderName).then(folder => {
        setAutoFolderId(folder.id);
        if (isUploaderOnly) { setSelectedFolderId(folder.id); setSelectedCollection(null); }
      }).catch(err => console.warn('[MediaLibrary] Failed to create user folder:', err));
    }
  }, [isLicenseValid, folders.length, adminName, defaultAdminName]);

  // Persist view mode
  const handleViewModeChange = (mode: ViewMode) => {
    setViewMode(mode);
    try { localStorage.setItem('inkd-view-mode', mode); } catch {}
  };

  // Calculate smart collection counts
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  
  const imageCount = effectiveMediaItems.filter(m => m.type === 'image').length;
  const videoCount = effectiveMediaItems.filter(m => m.type === 'video').length;
  const documentCount = effectiveMediaItems.filter(m => m.type !== 'image' && m.type !== 'video').length;
  const recentCount = effectiveMediaItems.filter(m => new Date(m.created_at) >= sevenDaysAgo).length;
  const untaggedCount = effectiveMediaItems.filter(m => !m.tags || m.tags.length === 0).length;
  const linkedCount = effectiveMediaItems.filter(m => m.topic_ids && m.topic_ids.length > 0).length;
  const unlinkedCount = effectiveMediaItems.filter(m => !m.topic_ids || m.topic_ids.length === 0).length;
  
  // Media count by folder
  // Helper: get all descendant folder IDs recursively
  const getAllDescendantFolderIds = useCallback((folderId: string): string[] => {
    const result: string[] = [folderId];
    const children = folders.filter(f => f.parent_id === folderId);
    for (const child of children) {
      result.push(...getAllDescendantFolderIds(child.id));
    }
    return result;
  }, [folders]);

  const mediaCountByFolder = useMemo(() => {
    const directCounts: Record<string, number> = {};
    folderItems.forEach(fi => {
      directCounts[fi.folder_id] = (directCounts[fi.folder_id] || 0) + 1;
    });
    // Build recursive counts: parent includes all descendants
    const counts: Record<string, number> = {};
    folders.forEach(folder => {
      const allIds = getAllDescendantFolderIds(folder.id);
      counts[folder.id] = allIds.reduce((sum, id) => sum + (directCounts[id] || 0), 0);
    });
    return counts;
  }, [folderItems, folders, getAllDescendantFolderIds]);

  // Filter, search, and sort media
  const filteredMedia = useMemo(() => {
    let result = effectiveMediaItems;
    
    // Apply smart collection filter
    if (selectedCollection) {
      switch (selectedCollection) {
        case 'all': break;
        case 'images': result = result.filter(m => m.type === 'image'); break;
        case 'videos': result = result.filter(m => m.type === 'video'); break;
        case 'documents': result = result.filter(m => m.type !== 'image' && m.type !== 'video'); break;
        case 'recent-7': result = result.filter(m => new Date(m.created_at) >= sevenDaysAgo); break;
        case 'recent-30': {
          const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
          result = result.filter(m => new Date(m.created_at) >= thirtyDaysAgo);
          break;
        }
        case 'untagged': result = result.filter(m => !m.tags || m.tags.length === 0); break;
        case 'linked': result = result.filter(m => m.topic_ids && m.topic_ids.length > 0); break;
        case 'unlinked': result = result.filter(m => !m.topic_ids || m.topic_ids.length === 0); break;
      }
    }
    
    // Apply folder filter — also include media tagged with folder owner's admin name
    if (selectedFolderId && !selectedCollection) {
      const allFolderIds = getAllDescendantFolderIds(selectedFolderId);
      const folderMediaIds = new Set(allFolderIds.flatMap(id => getMediaIdsInFolder(id)));
      // Check if this is a user root folder (e.g. "kartik-uploads") and extract the admin name
      const selectedFolder = folders.find(f => f.id === selectedFolderId);
      const folderAdminTag = selectedFolder && !selectedFolder.parent_id && selectedFolder.name.endsWith('-uploads')
        ? selectedFolder.name.replace('-uploads', '')
        : null;
      result = result.filter(m => folderMediaIds.has(m.id) || (folderAdminTag && m.tags?.includes(folderAdminTag)));
    }
    
    // Apply tag filter
    if (selectedFilterTags.length > 0) {
      result = result.filter(m => selectedFilterTags.every(tag => m.tags?.includes(tag)));
    }
    
    // Apply search query using selected mode
    if (searchQuery) {
      result = result.filter(m => 
        matchesSearch(searchQuery, {
          mode: searchMode,
          fields: [m.display_name, m.name, ...(m.tags || [])]
        })
      );
    }
    
    // Apply sorting
    result = [...result].sort((a, b) => {
      switch (sortOption) {
        case 'date-desc': return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        case 'date-asc': return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        case 'name-asc': return a.display_name.localeCompare(b.display_name);
        case 'name-desc': return b.display_name.localeCompare(a.display_name);
        case 'size-desc': return (b.file_size || 0) - (a.file_size || 0);
        case 'size-asc': return (a.file_size || 0) - (b.file_size || 0);
        default: return 0;
      }
    });
    
    return result;
  }, [effectiveMediaItems, searchQuery, searchMode, selectedFilterTags, sortOption, selectedCollection, selectedFolderId, folderItems, getMediaIdsInFolder]);

  // List view sort handler
  const handleListSort = (column: string) => {
    if (listSortColumn === column) {
      setListSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setListSortColumn(column);
      setListSortDirection('asc');
    }
    // Map to sort option
    const map: Record<string, SortOption> = {
      'name': listSortDirection === 'asc' ? 'name-desc' : 'name-asc',
      'date': listSortDirection === 'asc' ? 'date-desc' : 'date-asc',
      'size': listSortDirection === 'asc' ? 'size-desc' : 'size-asc',
    };
    if (map[column]) setSortOption(map[column]);
  };

  const toggleExpand = (courseId: string) => {
    const newExpanded = new Set(expandedCourses);
    newExpanded.has(courseId) ? newExpanded.delete(courseId) : newExpanded.add(courseId);
    setExpandedCourses(newExpanded);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || !hasMediaPermission) return;

    const validFiles: File[] = [];
    for (const file of Array.from(files)) {
      const isValid = file.type.startsWith('image/') || file.type.startsWith('video/') || file.type === 'application/pdf' || looksLikeModelName(file.name);
      if (!isValid) {
        addToast(`Skipped ${file.name}: not a supported file type`, 'error');
        continue;
      }
      if (file.size > 50 * 1024 * 1024) {
        addToast(`Skipped ${file.name}: file too large (max 50MB)`, 'error');
        continue;
      }
      validFiles.push(file);
    }

    if (validFiles.length > 0) {
      if (validFiles.length > 1) {
        setPendingUploadFiles(validFiles);
        setBulkUploadDialogOpen(true);
      } else {
        handleDirectUpload(validFiles);
      }
    }

    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDirectUpload = async (files: File[]) => {
    const uploadedIds: string[] = [];
    const toUpload: File[] = [];
    let skipped = 0;

    for (const file of files) {
      const existing = mediaItems.find(m => m.name === file.name);
      if (existing) {
        uploadedIds.push(existing.id);
        skipped += 1;
      } else {
        toUpload.push(file);
      }
    }
    if (skipped > 0) {
      addToast(
        skipped === 1
          ? `Skipped 1 existing file — tags will be merged.`
          : `Skipped ${skipped} existing files — tags will be merged.`,
        'info',
      );
    }

    if (toUpload.length > 0) {
      const { runWithConcurrency } = await import('@/lib/mediaOptimize');
      let failed = 0;
      let succeeded = 0;
      let completed = 0;
      setProgressState({
        step: toUpload.length === 1 ? 'Uploading file…' : `Uploading ${toUpload.length} files…`,
        completed: 0,
        total: toUpload.length,
        detail: toUpload[0].name,
      });
      try {
        await runWithConcurrency(toUpload, 4, async (file) => {
          const result = await uploadMedia(file);
          completed += 1;
          setProgressState({
            step: toUpload.length === 1 ? 'Uploading file…' : `Uploading files…`,
            completed,
            total: toUpload.length,
            detail: file.name,
          });
          if (result.ok === false) {
            failed += 1;
            const err = result.error;
            const suffix = err.status ? ` (${err.status})` : '';
            addToast(`Failed to upload ${file.name}${suffix}: ${err.message}`, 'error');
            return;
          }
          uploadedIds.push(result.data.id);
          succeeded += 1;
        });
      } finally {
        setProgressState(null);
      }
      if (succeeded > 0) {
        addToast(
          succeeded === 1 ? `Uploaded ${toUpload[0].name}` : `Uploaded ${succeeded} files`,
          'success',
        );
      } else if (failed === 0 && skipped === 0) {
        addToast('Nothing to upload', 'info');
      }
    }

    // Auto-place uploads in user's folder (all users)
    const targetRootFolder = selectedFolderId || autoFolderId;
    if (uploadedIds.length > 0 && targetRootFolder) {
      try {
        const dateStr = new Date().toISOString().split('T')[0];
        const subFolder = folders.find(f => f.name === dateStr && f.parent_id === targetRootFolder);
        let targetFolderId = targetRootFolder;
        if (!subFolder) {
          const newSub = await createFolder(dateStr, targetRootFolder);
          targetFolderId = newSub.id;
        } else {
          targetFolderId = subFolder.id;
        }
        await addMediaToFolder(targetFolderId, uploadedIds);
        const targetFolder = folders.find(f => f.id === targetFolderId);
        if (targetFolder) {
          await bulkAddTags(uploadedIds, [targetFolder.name.toLowerCase()]);
        }
      } catch (err) {
        console.warn('[MediaLibrary] Failed to auto-place uploads in folder:', err);
      }
    }
  };

  const { albums, createAlbum, addMediaToAlbum, getAlbumMedia } = useAlbums();

  const handleBulkUpload = async (uploadResult: BulkUploadResult) => {
    const { renamedFiles, tags, albumId, newAlbumName } = uploadResult;
    const uploadedMediaIds: string[] = [];

    const { runWithConcurrency } = await import('@/lib/mediaOptimize');
    let completed = 0;
    if (renamedFiles.length > 0) {
      setProgressState({
        step: `Uploading ${renamedFiles.length} file${renamedFiles.length === 1 ? '' : 's'}…`,
        completed: 0,
        total: renamedFiles.length,
        detail: renamedFiles[0].name,
      });
    }
    try {
      await runWithConcurrency(renamedFiles, 4, async (file) => {
        const result = await uploadMedia(file);
        completed += 1;
        setProgressState({
          step: 'Uploading files…',
          completed,
          total: renamedFiles.length,
          detail: file.name,
        });
        if (result.ok === false) {
          addToast(`Failed to upload ${file.name}: ${result.error.message}`, 'error');
          return;
        }
        uploadedMediaIds.push(result.data.id);
      });
    } finally {
      setProgressState(null);
    }

    if (uploadedMediaIds.length > 0) {
      if (tags.length > 0) {
        await bulkAddTags(uploadedMediaIds, tags);
      }
      addToast(
        uploadedMediaIds.length === 1
          ? `Uploaded ${renamedFiles[0].name}`
          : `Uploaded ${uploadedMediaIds.length} files`,
        'success',
      );
      // Auto-place in user's folder (all users)
      const targetRootFolder2 = selectedFolderId || autoFolderId;
      if (targetRootFolder2) {
        try {
          const dateStr = new Date().toISOString().split('T')[0];
          const subFolder = folders.find(f => f.name === dateStr && f.parent_id === targetRootFolder2);
          let targetFolder = targetRootFolder2;
          if (!subFolder) {
            const newSub = await createFolder(dateStr, targetRootFolder2);
            targetFolder = newSub.id;
          } else {
            targetFolder = subFolder.id;
          }
          await addMediaToFolder(targetFolder, uploadedMediaIds);
          const folderObj = folders.find(f => f.id === targetFolder);
          if (folderObj) {
            await bulkAddTags(uploadedMediaIds, [folderObj.name.toLowerCase()]);
          }
        } catch (err) {
          console.warn('[MediaLibrary] Failed to auto-place bulk uploads in folder:', err);
        }
      }
      // Album logic — all users can create albums
      {
        let targetAlbumId = albumId;
        if (newAlbumName) {
          try {
            const newAlbum = await createAlbum(newAlbumName);
            targetAlbumId = newAlbum.id;
            addToast(`Album "${newAlbumName}" created`, 'success');
          } catch (err: any) {
            console.error('[MediaLibrary] Album creation failed:', err);
            addToast(err?.message || 'Failed to create album', 'error');
          }
        }
        if (targetAlbumId) {
          try {
            await addMediaToAlbum(targetAlbumId, uploadedMediaIds);
            // Auto-tag with album name
            const albumObj = albums.find(a => a.id === targetAlbumId);
            const albumName = albumObj?.name || newAlbumName;
            if (albumName) {
              await bulkAddTags(uploadedMediaIds, [albumName.toLowerCase()]);
            }
          } catch { addToast('Failed to add to album', 'error'); }
        }
      }
    }
    setPendingUploadFiles([]);
  };
  
  const handleDownloadAlbum = async (albumId: string, albumName: string) => {
    setIsDownloading(true);
    try {
      setProgressState({ step: `Loading "${albumName}"…`, completed: 0, total: 1 });
      const albumMedia = await getAlbumMedia(albumId);
      if (albumMedia.length === 0) { addToast('Album is empty', 'error'); return; }
      const { zip, added, failed } = await buildMediaZip(albumMedia, (p) => {
        setProgressState({
          step: `Preparing ${albumName}…`,
          completed: p.completed,
          total: p.total,
          detail: p.currentName,
        });
      });
      if (added === 0) {
        addToast('None of these files could be downloaded — nothing was saved', 'error');
        return;
      }
      setProgressState({ step: 'Packaging ZIP archive…', completed: albumMedia.length, total: albumMedia.length });
      const content = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      saveAs(content, `${albumName.replace(/[^a-zA-Z0-9\-_]/g, '_')}-${Date.now()}.zip`);
      addToast(
        failed === 0
          ? 'Album download started'
          : `Album downloaded — ${failed} file(s) could not be read and were skipped`,
        failed === 0 ? 'success' : 'error',
      );
    } catch { addToast('Failed to download album', 'error'); }
    finally {
      setIsDownloading(false);
      setProgressState(null);
    }
  };

  const [draggedTopic, setDraggedTopic] = useState<{ courseId: string; topicId: string; topicTitle: string; courseTitle: string } | null>(null);

  const handleDragStart = (media: MediaItem) => {
    if (!canEditMediaItem(media)) return;
    setDraggedMedia(media);
  };

  const handleDragEnd = () => {
    setDraggedMedia(null);
    setDraggedTag(null);
    setDraggedTopic(null);
  };

  const handleDropOnTopic = async (courseId: string, topicId: string, topicTitle: string, courseTitle: string, sourceMedia = draggedMedia) => {
    const draggedMedia = sourceMedia;
    if (draggedMedia) {
      try {
        if (selectedMediaIds.has(draggedMedia.id) && selectedMediaIds.size > 1) {
          const ids = Array.from(selectedMediaIds);
          let successCount = 0;
          for (const id of ids) {
            const media = mediaItems.find(m => m.id === id);
            if (media) {
              await linkMediaToTopic(id, topicId, topicTitle, courseTitle);
              recordMediaLink(id, media.display_name, topicId);
              successCount++;
            }
          }
          addToast(`${successCount} media linked to "${topicTitle}"`, 'success');
          setSelectedMediaIds(new Set());
        } else {
          await linkMediaToTopic(draggedMedia.id, topicId, topicTitle, courseTitle);
          recordMediaLink(draggedMedia.id, draggedMedia.display_name, topicId);
          addToast(`Media linked to "${topicTitle}"`, 'success');
        }
      } catch { addToast('Failed to link media', 'error'); }
      setDraggedMedia(null);
    }
  };

  const handleDropTopicOnMedia = async (mediaId: string) => {
    if (draggedTopic) {
      try {
        if (selectedMediaIds.has(mediaId) && selectedMediaIds.size > 1) {
          const ids = Array.from(selectedMediaIds);
          let successCount = 0;
          for (const id of ids) {
            const media = mediaItems.find(m => m.id === id);
            if (media) {
              await linkMediaToTopic(id, draggedTopic.topicId, draggedTopic.topicTitle, draggedTopic.courseTitle);
              recordMediaLink(id, media.display_name, draggedTopic.topicId);
              successCount++;
            }
          }
          addToast(`${successCount} media linked to "${draggedTopic.topicTitle}"`, 'success');
          setSelectedMediaIds(new Set());
        } else {
          const media = mediaItems.find(m => m.id === mediaId);
          await linkMediaToTopic(mediaId, draggedTopic.topicId, draggedTopic.topicTitle, draggedTopic.courseTitle);
          if (media) recordMediaLink(mediaId, media.display_name, draggedTopic.topicId);
          addToast(`Media linked to "${draggedTopic.topicTitle}"`, 'success');
        }
      } catch { addToast('Failed to link media', 'error'); }
      setDraggedTopic(null);
    }
  };

  const handleTopicDragStart = (courseId: string, topicId: string, topicTitle: string, courseTitle: string) => {
    if (!hasMediaPermission) return;
    setDraggedTopic({ courseId, topicId, topicTitle, courseTitle });
  };

  const handleDropTagOnMedia = async (mediaId: string) => {
    if (draggedTag) {
      try {
        if (selectedMediaIds.has(mediaId) && selectedMediaIds.size > 1) {
          const ids = Array.from(selectedMediaIds);
          await bulkAddTags(ids, [draggedTag]);
          const items = mediaItems.filter(m => ids.includes(m.id));
          items.forEach(item => recordMediaTag(item.id, item.display_name, draggedTag));
          addToast(`Tag "${draggedTag}" added to ${ids.length} items`, 'success');
        } else {
          const media = mediaItems.find(m => m.id === mediaId);
          await addTag(mediaId, draggedTag);
          if (media) recordMediaTag(mediaId, media.display_name, draggedTag);
          addToast(`Tag "${draggedTag}" added`, 'success');
        }
      } catch { addToast('Failed to add tag', 'error'); }
      setDraggedTag(null);
    }
  };

  /**
   * Touch alternative to dragging a tag onto pictures. Same writes as the drop
   * path (`bulkAddTags` + history), just triggered by a tap on "Apply".
   */
  const applyTagToSelection = async (tag: string) => {
    const ids = Array.from(selectedMediaIds);
    if (ids.length === 0) return;
    try {
      await bulkAddTags(ids, [tag]);
      mediaItems
        .filter((m) => ids.includes(m.id))
        .forEach((item) => recordMediaTag(item.id, item.display_name, tag));
      addToast(`Tag "${tag}" added to ${ids.length} item${ids.length === 1 ? '' : 's'}`, 'success');
    } catch {
      addToast('Failed to add tag', 'error');
    }
  };


  const handleDropMediaOnTag = async (tag: string) => {
    if (draggedMedia) {
      try {
        if (selectedMediaIds.has(draggedMedia.id) && selectedMediaIds.size > 1) {
          const ids = Array.from(selectedMediaIds);
          await bulkAddTags(ids, [tag]);
          const items = mediaItems.filter(m => ids.includes(m.id));
          items.forEach(item => recordMediaTag(item.id, item.display_name, tag));
          addToast(`Added "${tag}" to ${ids.length} items`, 'success');
        } else {
          await addTag(draggedMedia.id, tag);
          recordMediaTag(draggedMedia.id, draggedMedia.display_name, tag);
          addToast(`Added "${tag}" to media`, 'success');
        }
      } catch { addToast('Failed to add tag', 'error'); }
      setDraggedMedia(null);
    }
  };

  const [editingOriginalName, setEditingOriginalName] = useState('');
  const startEditing = (media: MediaItem) => {
    setEditingId(media.id);
    setEditingName(media.display_name);
    setEditingOriginalName(media.display_name);
  };

  const saveEditing = async () => {
    if (editingId && editingName.trim() && editingName.trim() !== editingOriginalName) {
      try {
        await updateMediaDisplayName(editingId, editingName.trim());
        recordMediaRename(editingId, editingOriginalName, editingName.trim());
        addToast('Name updated', 'success');
      } catch (err) {
        // Keep the field open with the typed value so the rename is visibly
        // unfinished rather than silently reverting to the old name.
        addToast(
          isWriteRejected(err)
            ? 'Not saved — the database refused this rename (no permission, or the item no longer exists)'
            : 'Not saved — check your connection and try again',
          'error',
        );
        return;
      }
    }
    setEditingId(null);
    setEditingOriginalName('');
  };

  const handleAddTag = async () => {
    if (!selectedMedia || !newTag.trim()) return;
    try {
      const tagToAdd = newTag.trim();
      await addTag(selectedMedia.id, tagToAdd);
      recordMediaTag(selectedMedia.id, selectedMedia.display_name, tagToAdd);
      setNewTag('');
      addToast('Tag added', 'success');
    } catch { addToast('Failed to add tag', 'error'); }
  };

  const handleRemoveTag = async (tag: string) => {
    if (!selectedMedia) return;
    try {
      await removeTag(selectedMedia.id, tag);
      recordMediaUntag(selectedMedia.id, selectedMedia.display_name, tag);
      addToast('Tag removed', 'success');
    } catch { addToast('Failed to remove tag', 'error'); }
  };

  const handleUnlinkFromTopic = async (topicId: string) => {
    if (!selectedMedia) return;
    try {
      await unlinkMediaFromTopic(selectedMedia.id, topicId);
      recordMediaUnlink(selectedMedia.id, selectedMedia.display_name, topicId);
      addToast('Media unlinked from topic', 'success');
    } catch { addToast('Failed to unlink media', 'error'); }
  };

  const [passwordDialogState, setPasswordDialogState] = useState<{open: boolean; description: string; action: 'single' | 'bulk' | null}>({open: false, description: '', action: null});

  const handleDeleteMedia = async () => {
    if (!selectedMedia) return;
    setPasswordDialogState({open: true, description: 'Enter your Access Code (or type DELETE if no code is set) to confirm deletion:', action: 'single'});
  };

  const handlePasswordConfirm = async (password: string) => {
    if (!(await verifyPassword(password))) {
      addToast('Incorrect Access Code — deletion denied', 'error');
      setPasswordDialogState({open: false, description: '', action: null});
      return;
    }
    const action = passwordDialogState.action;
    setPasswordDialogState({open: false, description: '', action: null});

    const deleteOpts = { callerUserId: workspaceUserId, isSuperAdmin: !!isSuperAdmin, canEdit: !!canEdit };

    if (action === 'single' && selectedMedia) {
      // Ownership guard for uploaders
      if (isUploaderOnly && selectedMedia.user_id !== workspaceUserId) {
        addToast('You can only delete your own media', 'error');
        return;
      }
      try {
        await deleteMedia(selectedMedia.id, deleteOpts);
        setSelectedMedia(null);
        addToast('Media deleted', 'success');
      } catch (err: any) {
        addToast(err?.message || 'Failed to delete media', 'error');
      }
    } else if (action === 'bulk') {
      // Ownership guard for uploaders: filter to only own media
      if (isUploaderOnly) {
        const ownIds = Array.from(selectedMediaIds).filter(id => {
          const m = mediaItems.find(mi => mi.id === id);
          return m && m.user_id === workspaceUserId;
        });
        const blocked = selectedMediaIds.size - ownIds.length;
        if (blocked > 0) {
          addToast(`${blocked} file(s) skipped — you can only delete your own media`, 'error');
        }
        if (ownIds.length === 0) return;
        try {
          await bulkDeleteMedia(ownIds, deleteOpts);
          setSelectedMediaIds(new Set());
          setSelectedMedia(null);
          addToast(`Deleted ${ownIds.length} files`, 'success');
        } catch (err: any) {
          addToast(err?.message || 'Failed to delete some files', 'error');
        }
      } else {
        try {
          const count = selectedMediaIds.size;
          await bulkDeleteMedia(Array.from(selectedMediaIds), deleteOpts);
          setSelectedMediaIds(new Set());
          setSelectedMedia(null);
          addToast(`Deleted ${count} files`, 'success');
        } catch (err: any) {
          addToast(err?.message || 'Failed to delete some files', 'error');
        }
      }
    }
  };

  const [lastSelectedIndex, setLastSelectedIndex] = useState<number | null>(null);

  const handleMediaClick = (media: MediaItem, index: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (e.shiftKey && lastSelectedIndex !== null) {
      const start = Math.min(lastSelectedIndex, index);
      const end = Math.max(lastSelectedIndex, index);
      const newSelected = new Set(selectedMediaIds);
      for (let i = start; i <= end; i++) newSelected.add(filteredMedia[i].id);
      setSelectedMediaIds(newSelected);
    } else if (e.ctrlKey || e.metaKey) {
      const newSelected = new Set(selectedMediaIds);
      newSelected.has(media.id) ? newSelected.delete(media.id) : newSelected.add(media.id);
      setSelectedMediaIds(newSelected);
      setLastSelectedIndex(index);
    } else {
      setSelectedMedia(media);
      setLastSelectedIndex(index);
    }
  };

  const toggleMediaSelection = (mediaId: string, index: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const newSelected = new Set(selectedMediaIds);
    newSelected.has(mediaId) ? newSelected.delete(mediaId) : newSelected.add(mediaId);
    setSelectedMediaIds(newSelected);
    setLastSelectedIndex(index);
  };

  const selectAllMedia = () => setSelectedMediaIds(new Set(filteredMedia.map(m => m.id)));
  const deselectAllMedia = () => setSelectedMediaIds(new Set());

  const handleBulkDelete = async () => {
    if (selectedMediaIds.size === 0) return;
    setPasswordDialogState({open: true, description: `Enter your Access Code (or type DELETE if no code is set) to delete ${selectedMediaIds.size} file(s):`, action: 'bulk'});
  };

  const handleBulkTagApply = async (tagsToAdd: string[], tagsToRemove: string[]) => {
    const ids = Array.from(selectedMediaIds);
    try {
      if (tagsToAdd.length > 0) await bulkAddTags(ids, tagsToAdd);
      if (tagsToRemove.length > 0) await bulkRemoveTags(ids, tagsToRemove);
      addToast('Tags updated', 'success');
    } catch { addToast('Failed to update tags', 'error'); }
  };

  const handleDownloadSelected = async () => {
    if (selectedMediaIds.size === 0) return;
    setIsDownloading(true);
    try {
      const selectedItems = mediaItems.filter(m => selectedMediaIds.has(m.id));
      setProgressState({
        step: `Downloading ${selectedItems.length} file${selectedItems.length === 1 ? '' : 's'}…`,
        completed: 0,
        total: selectedItems.length,
      });
      const { zip, added, failed } = await buildMediaZip(selectedItems, (p) => {
        setProgressState({
          step: 'Downloading selected files…',
          completed: p.completed,
          total: p.total,
          detail: p.currentName,
        });
      });
      if (added === 0) {
        addToast('None of these files could be downloaded — nothing was saved', 'error');
        return;
      }
      setProgressState({ step: 'Packaging ZIP archive…', completed: selectedItems.length, total: selectedItems.length });
      const content = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      saveAs(content, `media-${Date.now()}.zip`);
      addToast(
        failed === 0
          ? 'Download started'
          : `Downloaded ${added} file(s) — ${failed} could not be read and were skipped`,
        failed === 0 ? 'success' : 'error',
      );
    } catch { addToast('Failed to create download', 'error'); }
    finally {
      setIsDownloading(false);
      setProgressState(null);
    }
  };

  // Comparison
  const handleCompare = () => {
    const items = mediaItems.filter(m => selectedMediaIds.has(m.id));
    if (items.length >= 2) {
      setComparisonItems(items.slice(0, 2));
      setShowComparison(true);
    } else {
      addToast('Select exactly 2 items to compare', 'error');
    }
  };

  // Move to folder - also auto-tag with folder name
  const handleMoveToFolder = async (folderId: string) => {
    try {
      const ids = Array.from(selectedMediaIds);
      await moveMediaToFolder(folderId, ids);
      if (folderId !== 'root') {
        const folder = folders.find(f => f.id === folderId);
        if (folder) await bulkAddTags(ids, [folder.name.toLowerCase().trim()]);
      }
      addToast(`Moved ${selectedMediaIds.size} items`, 'success');
      setSelectedMediaIds(new Set());
    } catch { addToast('Failed to move items', 'error'); }
  };

  // Copy to folder - also auto-tag with folder name
  const handleCopyToFolder = async (folderId: string) => {
    try {
      const ids = Array.from(selectedMediaIds);
      await copyMediaToFolder(folderId, ids);
      if (folderId !== 'root') {
        const folder = folders.find(f => f.id === folderId);
        if (folder) await bulkAddTags(ids, [folder.name.toLowerCase().trim()]);
      }
      addToast(`Copied ${selectedMediaIds.size} items to folder`, 'success');
      setSelectedMediaIds(new Set());
    } catch { addToast('Failed to copy items', 'error'); }
  };

  // Remove from current folder — instant action with 5-second Undo (non-destructive)
  const handleRemoveFromFolder = async () => {
    if (!selectedFolderId || selectedMediaIds.size === 0) return;
    const folderId = selectedFolderId;
    const removedIds = Array.from(selectedMediaIds);
    const count = removedIds.length;
    try {
      await removeMediaFromFolder(folderId, removedIds);
      setSelectedMediaIds(new Set());
      addToast(
        `Removed ${count} item${count === 1 ? '' : 's'} from folder`,
        'success',
        {
          actionLabel: 'Undo',
          durationMs: 5000,
          onAction: async () => {
            try {
              await addMediaToFolder(folderId, removedIds);
              addToast(`Restored ${count} item${count === 1 ? '' : 's'} to folder`, 'info');
            } catch {
              addToast('Could not restore items to folder', 'error');
            }
          },
        },
      );
    } catch { addToast('Failed to remove from folder', 'error'); }
  };

  // Folder drop handler - also auto-tag with folder name
  const handleDropMediaOnFolder = async (folderId: string, mediaIds: string[]) => {
    try {
      await addMediaToFolder(folderId, mediaIds);
      // Auto-tag with folder name
      const folder = folders.find(f => f.id === folderId);
      if (folder) {
        await bulkAddTags(mediaIds, [folder.name.toLowerCase().trim()]);
      }
      addToast(`Added ${mediaIds.length} items to folder`, 'success');
    } catch { addToast('Failed to add to folder', 'error'); }
  };

  const handleCreateFolder = async (name: string, parentId: string | null) => {
    try {
      await createFolder(name, parentId);
      addToast(`Folder "${name}" created`, 'success');
    } catch { addToast('Failed to create folder', 'error'); }
  };

  const handleRenameFolder = async (id: string, name: string) => {
    if (isUploaderOnly) {
      const folder = folders.find(f => f.id === id);
      if (folder && folder.user_id !== workspaceUserId) {
        addToast('You can only rename your own folders', 'error');
        return;
      }
    }
    try {
      await renameFolder(id, name);
      addToast('Folder renamed', 'success');
    } catch { addToast('Failed to rename folder', 'error'); }
  };

  const handleDeleteFolder = async (id: string) => {
    if (isUploaderOnly) {
      const folder = folders.find(f => f.id === id);
      if (folder && folder.user_id !== workspaceUserId) {
        addToast('You can only delete your own folders', 'error');
        return;
      }
    }
    try {
      await deleteFolder(id);
      if (selectedFolderId === id) setSelectedFolderId(null);
      addToast('Folder deleted', 'success');
    } catch { addToast('Failed to delete folder', 'error'); }
  };

  const handleTagRename = async (oldTag: string, newTag: string) => {
    try { await renameTagGlobally(oldTag, newTag); addToast(`Renamed "${oldTag}" to "${newTag}"`, 'success'); }
    catch { addToast('Failed to rename tag', 'error'); }
  };

  const handleTagDelete = async (tag: string) => {
    try { await deleteTagGlobally(tag); setSelectedFilterTags(selectedFilterTags.filter(t => t !== tag)); addToast(`Deleted tag "${tag}"`, 'success'); }
    catch { addToast('Failed to delete tag', 'error'); }
  };

  const handleTagCreate = async (tag: string) => {};

  const getTopicById = (topicId: string) => {
    for (const course of courses) {
      const topic = course.topics?.find(t => t.id === topicId);
      if (topic) return { topic, course };
    }
    return null;
  };

  const getTopicName = (topicId: string): string | null => {
    const result = getTopicById(topicId);
    return result?.topic.title || null;
  };

  const handleExpandedPrevious = () => {
    if (!expandedView) return;
    const index = filteredMedia.findIndex(m => m.id === expandedView.id);
    if (index > 0) setExpandedView(filteredMedia[index - 1]);
  };

  const handleExpandedNext = () => {
    if (!expandedView) return;
    const index = filteredMedia.findIndex(m => m.id === expandedView.id);
    if (index < filteredMedia.length - 1) setExpandedView(filteredMedia[index + 1]);
  };

  const expandedIndex = expandedView ? filteredMedia.findIndex(m => m.id === expandedView.id) : -1;

  /**
   * Annotating a picture ALWAYS creates a new library item. The source file is
   * never touched — there is no overwrite option anywhere in this flow.
   * Provenance goes in the existing metadata jsonb (no schema change).
   */
  const handleSaveAnnotation = async (blob: Blob, tags: string[], _ext: 'png' | 'gif') => {
    const source = expandedView;
    if (!source) return;
    const stem = `${source.display_name || source.name} — annotated`;
    const result = await uploadMediaBlob(blob, stem, undefined, {
      metadata: {
        derived_from: {
          media_id: source.id,
          name: source.display_name || source.name,
          annotated_at: new Date().toISOString(),
          source_kind: 'media-library',
        },
      },
    });

    if (!result.ok) {
      const err = result as { ok: false; error: { message: string } };
      addToast(err.error.message || 'Not saved', 'error');
      throw new Error(err.error.message || 'Annotation was not saved');
    }

    // Copying the source's tags is a convenience, never a precondition:
    // a tag failure must not turn a successful save into a failed one.
    const inherited = Array.from(new Set([...(source.tags || []), ...tags]));
    if (inherited.length) {
      try {
        await bulkAddTags([result.data.id], inherited);
      } catch (err) {
        console.error('Annotation saved, tag copy failed', err);
        addToast('Saved. Tags could not be copied across.', 'info');
      }
    }
    addToast('Annotation saved as a new picture — the original is unchanged.', 'success');
  };

  const expandedDerivedFrom = (() => {
    const meta = (expandedView as any)?.metadata as { derived_from?: { media_id?: string; name?: string } } | null | undefined;
    const id = meta?.derived_from?.media_id;
    return id ? { id, name: meta?.derived_from?.name } : null;
  })();


  // Breadcrumb path
  const folderPath = selectedFolderId ? getFolderPath(selectedFolderId) : [];

  // Drag start for list view
  const handleListDragStart = (media: MediaItem, e: React.DragEvent) => {
    if (!canEditMediaItem(media)) return;
    setDraggedMedia(media);
    // Set media IDs for folder drop
    const ids = selectedMediaIds.has(media.id) && selectedMediaIds.size > 1
      ? Array.from(selectedMediaIds)
      : [media.id];
    e.dataTransfer.setData('application/media-ids', JSON.stringify(ids));
  };

  // Grid drag start with data transfer
  const handleGridDragStart = (media: MediaItem, e: React.DragEvent) => {
    if (!canEditMediaItem(media)) return;
    setDraggedMedia(media);
    const ids = selectedMediaIds.has(media.id) && selectedMediaIds.size > 1
      ? Array.from(selectedMediaIds)
      : [media.id];
    e.dataTransfer.setData('application/media-ids', JSON.stringify(ids));
  };

  return (
    <div className="flex h-full min-w-0 overflow-hidden">
      <nav aria-label="Library panels" className="flex flex-col shrink-0 gap-2 p-1 border-r border-border/50 bg-card/50">
        <button aria-label="Open folders" aria-expanded={mobileFoldersOpen} title="Folders" onClick={() => { setMobileFoldersOpen(!mobileFoldersOpen); setMobileTagsOpen(false); setMobileCourseTreeOpen(false); }} className="min-h-[44px] min-w-[44px] rounded-lg hover:bg-muted flex items-center justify-center"><FolderOpen className="h-5 w-5" /></button>
        <button aria-label="Open tags" aria-expanded={mobileTagsOpen} title="Tags" onClick={() => { setMobileTagsOpen(!mobileTagsOpen); setMobileFoldersOpen(false); setMobileCourseTreeOpen(false); }} className="min-h-[44px] min-w-[44px] rounded-lg hover:bg-muted flex items-center justify-center"><Tag className="h-5 w-5" /></button>
        {!isUploaderOnly && !isPresenterOnly && <button aria-label="Open courses" aria-expanded={mobileCourseTreeOpen} title="Courses" onClick={() => { setMobileCourseTreeOpen(!mobileCourseTreeOpen); setMobileFoldersOpen(false); setMobileTagsOpen(false); }} className="min-h-[44px] min-w-[44px] rounded-lg hover:bg-muted flex items-center justify-center"><BookOpen className="h-5 w-5" /></button>}
      </nav>
      {/* Tag Panel - Mobile Sheet */}
      {(
        <LibraryPanel open={mobileTagsOpen} onOpenChange={setMobileTagsOpen} docked={!isMobile} title="Tags">
            <TagPanel
              allTags={allTags}
              selectedTags={selectedFilterTags}
              onTagSelect={(tag) => { setSelectedFilterTags([tag]); if (isMobile) setMobileTagsOpen(false); }}
              onTagDeselect={(tag) => setSelectedFilterTags(selectedFilterTags.filter(t => t !== tag))}
              onTagCtrlSelect={(tag) => {
                if (selectedFilterTags.includes(tag)) {
                  setSelectedFilterTags(selectedFilterTags.filter(t => t !== tag));
                } else {
                  setSelectedFilterTags([...selectedFilterTags, tag]);
                }
              }}
              onTagRename={handleTagRename}
              onTagDelete={handleTagDelete}
              onTagCreate={handleTagCreate}
              onDragStart={(tag) => setDraggedTag(tag)}
              onDragEnd={handleDragEnd}
              onMediaDropOnTag={handleDropMediaOnTag}
              isAuthenticated={hasMediaPermission}
              draggedTag={draggedTag}
              draggedMedia={!!draggedMedia}
              selectionCount={selectedMediaIds.size}
              onApplyTagToSelection={async (tag) => { await applyTagToSelection(tag); if (isMobile) setMobileTagsOpen(false); }}
            />

        </LibraryPanel>
      )}

      {/* Folder Tree Panel - Mobile Sheet */}
      {(
        <LibraryPanel open={mobileFoldersOpen} onOpenChange={setMobileFoldersOpen} docked={!isMobile} title="Folders">
            <FolderTreePanel
              folders={isUploaderOnly ? folders.filter(f => {
                const uploaderName = (defaultAdminName ? `${defaultAdminName}-uploads` : null) || adminName || 'uploads';
                const mainFolder = folders.find(fl => fl.name === uploaderName && !fl.parent_id);
                if (!mainFolder) return false;
                return f.id === mainFolder.id || f.parent_id === mainFolder.id;
              }) : folders}
              selectedFolderId={selectedFolderId}
              selectedCollection={isUploaderOnly ? null : selectedCollection}
              onSelectFolder={(id) => { setSelectedFolderId(id); if (isMobile) setMobileFoldersOpen(false); }}
              onSelectCollection={isUploaderOnly ? () => {} : (c) => { setSelectedCollection(c); if (isMobile) setMobileFoldersOpen(false); }}
              onCreateFolder={handleCreateFolder}
              onRenameFolder={handleRenameFolder}
              onDeleteFolder={handleDeleteFolder}
              onDropMediaOnFolder={handleDropMediaOnFolder}
              isAuthenticated={hasMediaPermission}
              isUploaderOnly={isUploaderOnly}
              isSuperAdmin={isSuperAdmin}
              currentUserId={workspaceUserId}
              mediaCountByFolder={mediaCountByFolder}
              totalMedia={effectiveMediaItems.length}
              imageCount={imageCount}
              videoCount={videoCount}
              documentCount={documentCount}
              recentCount={recentCount}
              untaggedCount={untaggedCount}
              linkedCount={linkedCount}
              unlinkedCount={unlinkedCount}
            />
        </LibraryPanel>
      )}

      {/* Left Sidebar - Course Tree (hidden for uploaders, presenters, and mobile) */}
      {!isUploaderOnly && !isPresenterOnly && <LibraryPanel open={mobileCourseTreeOpen} onOpenChange={setMobileCourseTreeOpen} docked={!isMobile} title="Link Media to Topic">
        <aside className="flex-1 min-h-0 glass-panel flex flex-col">
        <div className="p-3 border-b border-border/50">
          <h2 className="font-semibold text-xs text-muted-foreground">Select media, then tap a topic to link</h2>
        </div>
        <div className="flex-1 overflow-y-auto scrollbar-thin p-2">
          {courses.length === 0 ? (
            <div className="text-center text-muted-foreground text-xs py-8 px-4"><p>No courses yet</p></div>
          ) : (
            <div className="space-y-1">
              {courses.map((course) => (
                <div key={course.id}>
                  <div className="tree-item cursor-pointer text-sm" onClick={() => toggleExpand(course.id)}>
                    {expandedCourses.has(course.id) ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                    <BookOpen className="h-3 w-3 text-primary" />
                    <span className="flex-1 truncate text-xs" title={course.title}>{course.title}</span>
                  </div>
                  {expandedCourses.has(course.id) && (
                    <div className="ml-4 mt-1 space-y-0.5">
                      {course.topics?.map((topic) => (
                        <button
                          key={topic.id}
                          type="button"
                          onClick={async () => {
                            const source = draggedMedia || mediaItems.find(m => selectedMediaIds.has(m.id));
                            if (!source) { addToast('Select media before choosing a topic', 'info'); return; }
                            await handleDropOnTopic(course.id, topic.id, topic.title, course.title, source);
                          }}
                          className={cn(
                            'tree-item w-full text-left min-h-[44px] pl-3 text-xs transition-colors cursor-grab',
                            draggedMedia && 'hover:bg-primary/20 hover:border-primary/50 border border-transparent rounded'
                          )}
                          draggable={hasMediaPermission}
                          onDragStart={(e) => { e.stopPropagation(); handleTopicDragStart(course.id, topic.id, topic.title, course.title); }}
                          onDragEnd={handleDragEnd}
                          onDragOver={(e) => { if (draggedMedia) { e.preventDefault(); e.currentTarget.classList.add('bg-primary/20'); } }}
                          onDragLeave={(e) => { e.currentTarget.classList.remove('bg-primary/20'); }}
                          onDrop={(e) => {
                            e.preventDefault();
                            e.currentTarget.classList.remove('bg-primary/20');
                            if (draggedMedia) handleDropOnTopic(course.id, topic.id, topic.title, course.title);
                          }}
                        >
                          <FileText className="h-3 w-3" />
                          <span className="flex-1 truncate" title={topic.title}>{topic.title}</span>
                          {mediaItems.filter(m => m.topic_ids?.includes(topic.id)).length > 0 && (
                            <span className="text-[10px] bg-primary/20 text-primary px-1 rounded">
                              {mediaItems.filter(m => m.topic_ids?.includes(topic.id)).length}
                            </span>
                          )}
                        </button>
                      ))}
                      {(!course.topics || course.topics.length === 0) && (
                        <p className="text-[10px] text-muted-foreground px-3 py-1">No topics</p>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </aside></LibraryPanel>}

      {/* Main Content */}
      <main className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden">
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'media' | 'albums' | 'deleted')} className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="border-b border-border/50 px-4 pt-2">
            <TabsList className="bg-transparent">
              <TabsTrigger value="media" className="data-[state=active]:bg-muted">
                <Image className="h-4 w-4 mr-2" />
                Media
              </TabsTrigger>
              {(!isUploaderOnly) && (
                <TabsTrigger value="albums" className="data-[state=active]:bg-muted">
                  <Folder className="h-4 w-4 mr-2" />
                  Albums
                </TabsTrigger>
              )}
              {isSuperAdmin && (
                <TabsTrigger value="deleted" className="data-[state=active]:bg-muted">
                  <Trash2 className="h-4 w-4 mr-2" />
                  Deleted Archives
                </TabsTrigger>
              )}
            </TabsList>
          </div>

          <TabsContent value="albums" className="flex-1 overflow-auto p-4 mt-0">
            <AlbumsSection 
              canEdit={hasMediaPermission} 
              canReorder={canReorderAlbums}
              onDownloadAlbum={handleDownloadAlbum}
              isDownloading={isDownloading}
            />
          </TabsContent>

          {isSuperAdmin && (
            <TabsContent value="deleted" className="flex-1 overflow-auto p-4 mt-0">
              <DeletedArchivesSection />
            </TabsContent>
          )}

          <TabsContent value="media" className="flex-1 flex flex-col min-h-0 mt-0">
            {/* Enhanced Selection Bar */}
            <MediaSelectionBar
              selectedCount={selectedMediaIds.size}
              totalCount={filteredMedia.length}
              onSelectAll={selectAllMedia}
              onDeselectAll={deselectAllMedia}
              onDownload={handleDownloadSelected}
              onBulkTag={() => setBulkTagDialogOpen(true)}
              onBulkDelete={handleBulkDelete}
              isDownloading={isDownloading}
              isAuthenticated={hasMediaPermission}
              canDownload={hasMediaPermission}
              allSelected={selectedMediaIds.size === filteredMedia.length && filteredMedia.length > 0}
              hasFilters={searchQuery.length > 0 || selectedFilterTags.length > 0}
              selectedFolderId={selectedFolderId}
              onRemoveFromFolder={handleRemoveFromFolder}
              onCopyToFolder={() => setCopyToFolderOpen(true)}
            />

            {/* Extra batch actions when items selected */}
            {selectedMediaIds.size > 0 && hasMediaPermission && (
              <div className="px-4 py-1.5 border-b border-border/30 flex items-center gap-2 bg-muted/20">
                <button
                  onClick={() => setMoveToFolderOpen(true)}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-muted hover:bg-muted/80 text-xs transition-colors"
                >
                  <Folder className="h-3.5 w-3.5" />
                  Move to Folder
                </button>
                {selectedMediaIds.size === 2 && (
                  <button
                    onClick={handleCompare}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-muted hover:bg-muted/80 text-xs transition-colors"
                  >
                    <Columns2 className="h-3.5 w-3.5" />
                    Compare
                  </button>
                )}
              </div>
            )}

            {/* Shared page header */}
            <div className="px-3 pt-3">
              <PageHeader
                icon={Image}
                title="Media Library"
                subtitle="Upload, tag and organise your media"
                count={filteredMedia.length}
                className="mb-0"
              />
            </div>

            {/* Toolbar */}
            <div className={cn("p-3 border-b border-border/50 gap-3", "flex flex-wrap items-center justify-between")}>

              <div className="flex items-center gap-3">
                {/* Breadcrumb */}
                {selectedFolderId && !selectedCollection ? (
                  <Breadcrumb>
                    <BreadcrumbList>
                      <BreadcrumbItem>
                        <BreadcrumbLink 
                          className="cursor-pointer text-xs"
                          onClick={() => { setSelectedFolderId(null); setSelectedCollection('all'); }}
                        >
                          All Media
                        </BreadcrumbLink>
                      </BreadcrumbItem>
                      {folderPath.map((folder, i) => (
                        <span key={folder.id} className="contents">
                          <BreadcrumbSeparator />
                          <BreadcrumbItem>
                            {i === folderPath.length - 1 ? (
                              <BreadcrumbPage className="text-xs">{folder.name}</BreadcrumbPage>
                            ) : (
                              <BreadcrumbLink 
                                className="cursor-pointer text-xs"
                                onClick={() => setSelectedFolderId(folder.id)}
                              >
                                {folder.name}
                              </BreadcrumbLink>
                            )}
                          </BreadcrumbItem>
                        </span>
                      ))}
                    </BreadcrumbList>
                  </Breadcrumb>
                ) : null}

              </div>
          
              {/* Search */}
              <div className={cn("flex items-center gap-2", isMobile ? "flex-1 w-full" : "flex-1 max-w-md")}>
                <div className="relative flex-1">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by name or tag..."
                    aria-label="Search media"
                    className="w-full pl-8 pr-8 py-1.5 rounded-lg bg-muted border border-border/50 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                  {searchQuery && (
                    <button onClick={() => setSearchQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 hover:bg-background rounded">
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
                <SearchModeToggle mode={searchMode} onModeChange={setSearchMode} />
              </div>

              {/* Sort + View toggle + Actions */}
              <div className={cn("flex items-center gap-2 flex-wrap")}>
                <MediaSortDropdown value={sortOption} onChange={setSortOption} />
                
                {/* View toggle */}
                <div className="flex items-center bg-muted rounded-lg p-0.5">
                  <button
                    onClick={() => handleViewModeChange('grid')}
                    className={cn('p-1.5 rounded transition-colors', viewMode === 'grid' ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground')}
                    title="Grid view"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => handleViewModeChange('list')}
                    className={cn('p-1.5 rounded transition-colors', viewMode === 'list' ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground')}
                    title="List view"
                  >
                    <List className="h-3.5 w-3.5" />
                  </button>
                </div>

                {selectedFilterTags.length > 0 && (
                  <div className="flex items-center gap-1 px-2 py-1 bg-primary/10 rounded-lg">
                    <Filter className="h-3 w-3 text-primary" />
                    <span className="text-xs text-primary">{selectedFilterTags.length} filter{selectedFilterTags.length !== 1 ? 's' : ''}</span>
                    <button onClick={() => setSelectedFilterTags([])} className="p-0.5 hover:bg-primary/20 rounded">
                      <X className="h-3 w-3 text-primary" />
                    </button>
                  </div>
                )}

                {hasMediaPermission && (
                  <>
                    <input ref={fileInputRef} type="file" multiple accept="image/*,video/*,application/pdf,.glb,.gltf,.stl,.ply" onChange={handleFileSelect} className="hidden" />
                    {!isUploaderOnly && !isMobile && (
                      <>
                        {isSuperAdmin && (
                          <button
                            onClick={async () => {
                              const count = await deduplicateMedia();
                              if (count > 0) {
                                addToast(`Deduplicated: ${count} duplicate(s) moved to Deleted Archives`, 'success');
                              } else {
                                addToast('No duplicates found', 'success');
                              }
                            }}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-foreground text-sm transition-colors"
                            title="Find and soft-delete duplicate media files (keeps oldest, merges tags)"
                          >
                            <Filter className="h-3.5 w-3.5" />
                            Deduplicate
                          </button>
                        )}
                      </>
                    )}
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-sm transition-colors disabled:opacity-50"
                    >
                      {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                      Upload
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Media Content */}
            <div
              ref={mediaScrollRef}
              onScroll={(e) => {
                scrollTopRef.current = e.currentTarget.scrollTop;
                saveViewPlace<MediaLibraryPlace>('media-library', {
                  searchQuery,
                  searchMode,
                  selectedFilterTags,
                  sortOption,
                  activeTab,
                  selectedFolderId,
                  selectedCollection,
                  scrollTop: scrollTopRef.current,
                });
              }}
              className="flex-1 min-h-0 overflow-y-auto scrollbar-thin p-4"
            >
              {filteredMedia.length === 0 ? (
                <div className="flex-1 flex items-center justify-center h-full">
                  <div className="text-center max-w-md">
                    <div className="h-16 w-16 mx-auto mb-4 rounded-2xl bg-gradient-to-br from-primary/20 to-accent/20 flex items-center justify-center">
                      <Image className="h-8 w-8 text-primary" />
                    </div>
                    <h2 className="text-lg font-bold mb-2">
                      {searchQuery || selectedFilterTags.length > 0 ? 'No Results' : 'No Media Yet'}
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      {searchQuery || selectedFilterTags.length > 0
                        ? 'Try different search terms or filters'
                        : hasMediaPermission ? 'Upload images, videos, and documents' : 'Sign in to upload media'}
                    </p>
                  </div>
                </div>
              ) : viewMode === 'list' ? (
                <MediaListView
                  media={filteredMedia}
                  selectedIds={selectedMediaIds}
                  selectedMedia={selectedMedia}
                  onMediaClick={handleMediaClick}
                  onToggleSelection={toggleMediaSelection}
                  onDoubleClick={(media) => setExpandedView(media)}
                  isAuthenticated={hasMediaPermission}
                  editingId={editingId}
                  editingName={editingName}
                  onStartEdit={startEditing}
                  onSaveEdit={saveEditing}
                  onEditNameChange={setEditingName}
                  sortColumn={listSortColumn}
                  sortDirection={listSortDirection}
                  onSort={handleListSort}
                  getTopicName={getTopicName}
                  onDragStart={handleListDragStart}
                />
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
                  {filteredMedia.map((media, index) => (
                    <div
                      key={media.id}
                      className={cn(
                        'media-grid-item group cursor-pointer relative',
                        selectedMedia?.id === media.id && 'ring-2 ring-primary',
                        selectedMediaIds.has(media.id) && 'ring-2 ring-primary/70',
                        draggedTag && 'hover:ring-2 hover:ring-accent',
                        draggedTopic && 'hover:ring-2 hover:ring-primary'
                      )}
                      draggable={hasMediaPermission}
                      onDragStart={(e) => handleGridDragStart(media, e)}
                      onDragEnd={handleDragEnd}
                      onDragOver={(e) => { if (draggedTag || draggedTopic) { e.preventDefault(); e.stopPropagation(); } }}
                      onDrop={(e) => {
                        if (draggedTag) { e.preventDefault(); e.stopPropagation(); handleDropTagOnMedia(media.id); }
                        if (draggedTopic) { e.preventDefault(); e.stopPropagation(); handleDropTopicOnMedia(media.id); }
                      }}
                      onClick={(e) => handleMediaClick(media, index, e)}
                      onDoubleClick={() => setExpandedView(media)}
                    >
                      {hasMediaPermission && (
                        <div 
                          className={cn(
                            'absolute top-1.5 left-1.5 z-10 transition-opacity [@media(hover:none)]:opacity-100',
                            selectedMediaIds.size > 0 || selectedMediaIds.has(media.id) ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                          )}
                          onClick={(e) => toggleMediaSelection(media.id, index, e)}
                        >
                          <div className={cn(
                            'w-5 h-5 rounded border-2 flex items-center justify-center transition-colors',
                            selectedMediaIds.has(media.id) ? 'bg-primary border-primary' : 'bg-background/80 border-border hover:border-primary'
                          )}>
                            {selectedMediaIds.has(media.id) && <Check className="h-3 w-3 text-primary-foreground" />}
                          </div>
                        </div>
                      )}

                      <div className="aspect-square overflow-hidden bg-muted">
                        {media.type === 'image' ? (
                          <>
                            <div className="w-full h-full animate-pulse bg-muted absolute inset-0 z-0" />
                            <ResilientMediaImage src={media.url || ''} alt={media.display_name} className="w-full h-full object-cover relative z-[1]" loading="lazy" referrerPolicy="no-referrer" onLoad={(e) => { const prev = e.currentTarget.previousElementSibling as HTMLElement; if (prev) prev.style.display = 'none'; }} />
                          </>
                        ) : media.type === 'video' ? (
                          <div className="relative w-full h-full">
                            <video src={media.url} className="w-full h-full object-cover" />
                            <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                              <Video className="h-6 w-6 text-white" />
                            </div>
                          </div>
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-muted">
                            <FileText className="h-8 w-8 text-muted-foreground" />
                          </div>
                        )}
                      </div>
                      <div className="p-1.5">
                        {editingId === media.id ? (
                          <div className="flex gap-1">
                            <input
                              type="text"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              onKeyDown={(e) => e.key === 'Enter' && saveEditing()}
                              onBlur={saveEditing}
                              className="flex-1 px-1 py-0.5 text-[10px] bg-muted rounded border border-border focus:outline-none focus:ring-1 focus:ring-primary"
                              autoFocus
                              onClick={(e) => e.stopPropagation()}
                            />
                            <button onClick={(e) => { e.stopPropagation(); saveEditing(); }} className="p-0.5">
                              <Check className="h-3 w-3 text-success" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1 group/name">
                            <p className="text-[10px] text-muted-foreground truncate flex-1" title={media.display_name}>{media.display_name}</p>
                            {hasMediaPermission && (
                              <button onClick={(e) => { e.stopPropagation(); startEditing(media); }} className="opacity-0 group-hover/name:opacity-100 p-0.5 hover:bg-muted rounded transition-opacity">
                                <Edit2 className="h-2.5 w-2.5" />
                              </button>
                            )}
                          </div>
                        )}
                        {media.tags && media.tags.length > 0 && (
                          <div className="flex flex-wrap gap-0.5 mt-0.5">
                            {media.tags.slice(0, 2).map((tag, tagIdx) => (
                              <span key={`${media.id}-tag-${tagIdx}`} className="text-[9px] bg-primary/20 text-primary px-1 rounded" title={tag}>{tag}</span>
                            ))}
                            {media.tags.length > 2 && <span className="text-[9px] text-muted-foreground">+{media.tags.length - 2}</span>}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </main>

      {/* Right Panel - Media Details (Desktop) */}
      {selectedMedia && !compactNavigation && (
        <aside className="w-72 glass-panel border-l border-border/50 flex flex-col">
          <div className="p-3 border-b border-border/50 flex items-center justify-between">
            <h3 className="font-semibold text-sm">Details</h3>
            <button onClick={() => setSelectedMedia(null)} className="p-1 hover:bg-muted rounded transition-colors">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            <div className="aspect-video rounded-lg overflow-hidden bg-muted cursor-pointer" onClick={() => setExpandedView(selectedMedia)}>
              {selectedMedia.type === 'image' ? (
                <ResilientMediaImage src={selectedMedia.url || ''} alt={selectedMedia.display_name} className="w-full h-full object-contain" referrerPolicy="no-referrer" />
              ) : selectedMedia.type === 'video' ? (
                <video src={selectedMedia.url} controls className="w-full h-full" />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-muted">
                  <FileText className="h-12 w-12 text-muted-foreground" />
                  <span className="text-xs text-muted-foreground ml-2">PDF Document</span>
                </div>
              )}
            </div>
            <div>
              <h4 className="font-medium text-sm">{selectedMedia.display_name}</h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                {selectedMedia.type} • {selectedMedia.file_size ? `${(selectedMedia.file_size / 1024 / 1024).toFixed(2)} MB` : 'Unknown size'}
              </p>
            </div>
            <div>
              <h4 className="text-xs font-medium flex items-center gap-2 mb-1.5"><Tag className="h-3 w-3" />Tags</h4>
              <div className="flex flex-wrap gap-1 mb-2">
                {selectedMedia.tags?.map((tag) => (
                  <span key={tag} className="inline-flex items-center gap-1 text-[10px] bg-primary/20 text-primary px-1.5 py-0.5 rounded">
                    {tag}
                    {hasMediaPermission && (
                      <button onClick={() => handleRemoveTag(tag)} className="hover:text-destructive"><X className="h-2.5 w-2.5" /></button>
                    )}
                  </span>
                ))}
              </div>
              {hasMediaPermission && (
                <div className="flex gap-1">
                  <input type="text" value={newTag} onChange={(e) => setNewTag(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleAddTag()} placeholder="Add tag..." className="flex-1 px-2 py-1 text-xs rounded bg-muted border border-border/50 focus:outline-none focus:ring-1 focus:ring-primary" maxLength={50} />
                  <button onClick={handleAddTag} className="px-2 py-1 rounded bg-primary text-primary-foreground text-xs">Add</button>
                </div>
              )}
            </div>
            <div>
              <h4 className="text-xs font-medium flex items-center gap-2 mb-1.5"><FileText className="h-3 w-3" />Linked Topics</h4>
              {selectedMedia.topic_ids && selectedMedia.topic_ids.length > 0 ? (
                <div className="space-y-1">
                  {selectedMedia.topic_ids.map((topicId) => {
                    const result = getTopicById(topicId);
                    if (!result) return null;
                    return (
                      <div key={topicId} className="flex items-center justify-between p-1.5 bg-muted rounded text-xs">
                        <div>
                          <p className="font-medium">{result.topic.title}</p>
                          <p className="text-[10px] text-muted-foreground">{result.course.title}</p>
                        </div>
                        {hasMediaPermission && (
                          <button onClick={() => handleUnlinkFromTopic(topicId)} className="p-1 hover:bg-destructive/20 hover:text-destructive rounded transition-colors" title="Unlink">
                            <Unlink className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Not linked to any topics</p>
              )}
            </div>
            {hasMediaPermission && (
              <button onClick={handleDeleteMedia} className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg bg-destructive/10 hover:bg-destructive/20 text-destructive text-xs transition-colors">
                <Trash2 className="h-3 w-3" />
                Delete Media
              </button>
            )}
          </div>
        </aside>
      )}

      {/* Media Details - phone and tablet drawer */}
      {compactNavigation && (
        <Sheet open={!!selectedMedia} onOpenChange={(open) => { if (!open) setSelectedMedia(null); }}>
          <SheetContent side="right" className="w-[300px] p-0 flex flex-col">
            <SheetHeader className="p-4 border-b border-border/50">
              <SheetTitle>Details</SheetTitle>
            </SheetHeader>
            {selectedMedia && (
              <>
                <div className="overflow-y-auto flex-1 p-3 space-y-3">
                  <div className="aspect-video rounded-lg overflow-hidden bg-muted cursor-pointer" onClick={() => setExpandedView(selectedMedia)}>
                    {selectedMedia.type === 'image' ? (
                      <ResilientMediaImage src={selectedMedia.url || ''} alt={selectedMedia.display_name} className="w-full h-full object-contain" referrerPolicy="no-referrer" />
                    ) : selectedMedia.type === 'video' ? (
                      <video src={selectedMedia.url} controls className="w-full h-full" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-muted">
                        <FileText className="h-12 w-12 text-muted-foreground" />
                      </div>
                    )}
                  </div>
                  <div>
                    <h4 className="font-medium text-sm">{selectedMedia.display_name}</h4>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {selectedMedia.type} • {selectedMedia.file_size ? `${(selectedMedia.file_size / 1024 / 1024).toFixed(2)} MB` : 'Unknown size'}
                    </p>
                  </div>
                  <div>
                    <h4 className="text-xs font-medium flex items-center gap-2 mb-1.5"><Tag className="h-3 w-3" />Tags</h4>
                    <div className="flex flex-wrap gap-1 mb-2">
                      {selectedMedia.tags?.map((tag) => (
                        <span key={tag} className="inline-flex items-center gap-1 text-[10px] bg-primary/20 text-primary px-1.5 py-0.5 rounded">
                          {tag}
                          {hasMediaPermission && (
                            <button onClick={() => handleRemoveTag(tag)} className="hover:text-destructive"><X className="h-2.5 w-2.5" /></button>
                          )}
                        </span>
                      ))}
                    </div>
                    {hasMediaPermission && (
                      <div className="flex gap-1">
                        <input type="text" value={newTag} onChange={(e) => setNewTag(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleAddTag()} placeholder="Add tag..." className="flex-1 px-2 py-1 text-xs rounded bg-muted border border-border/50 focus:outline-none focus:ring-1 focus:ring-primary" maxLength={50} />
                        <button onClick={handleAddTag} className="px-2 py-1 rounded bg-primary text-primary-foreground text-xs">Add</button>
                      </div>
                    )}
                  </div>
                  <div>
                    <h4 className="text-xs font-medium flex items-center gap-2 mb-1.5"><FileText className="h-3 w-3" />Linked Topics</h4>
                    {selectedMedia.topic_ids && selectedMedia.topic_ids.length > 0 ? (
                      <div className="space-y-1">
                        {selectedMedia.topic_ids.map((topicId) => {
                          const result = getTopicById(topicId);
                          if (!result) return null;
                          return (
                            <div key={topicId} className="flex items-center justify-between p-1.5 bg-muted rounded text-xs">
                              <div>
                                <p className="font-medium">{result.topic.title}</p>
                                <p className="text-[10px] text-muted-foreground">{result.course.title}</p>
                              </div>
                              {hasMediaPermission && (
                                <button onClick={() => handleUnlinkFromTopic(topicId)} className="p-1 hover:bg-destructive/20 hover:text-destructive rounded transition-colors" title="Unlink">
                                  <Unlink className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">Not linked to any topics</p>
                    )}
                  </div>
                </div>
                {/* Sticky delete button at bottom */}
                {hasMediaPermission && (
                  <div className="p-3 border-t border-border/50 bg-background">
                    <button onClick={handleDeleteMedia} className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-destructive/10 hover:bg-destructive/20 text-destructive text-sm font-medium transition-colors min-h-[44px]">
                      <Trash2 className="h-4 w-4" />
                      Delete Media
                    </button>
                  </div>
                )}
              </>
            )}
          </SheetContent>
        </Sheet>
      )}

      {/* Expanded View Modal */}
      <MediaExpandedView
        media={expandedView}
        onClose={() => setExpandedView(null)}
        onPrevious={handleExpandedPrevious}
        onNext={handleExpandedNext}
        hasPrevious={expandedIndex > 0}
        hasNext={expandedIndex < filteredMedia.length - 1}
        canDownload={isSuperAdmin || (expandedView ? (expandedView.user_id === workspaceUserId || expandedView.tags?.includes(adminName || '__none__') === true) : false)}
        /* Annotating never mutates the source: the save creates a NEW item in
           the user's own tenant, so it is gated on own-tenant creation rights,
           not on write access to the (possibly shared) original. */
        annotatable={hasMediaPermission}
        onSaveAnnotation={hasMediaPermission ? handleSaveAnnotation : undefined}
        /* Thumbnail bookkeeping only, and only for people who may write. */
        onModelPoster={hasMediaPermission && expandedView
          ? (blob) => { void saveModelPoster(expandedView.id, expandedView.storage_path, blob); }
          : undefined}
        readOnlyReason={mediaReadOnlyReason(expandedView)}
        derivedFrom={expandedDerivedFrom}
        onOpenDerivedFrom={(id) => {
          const target = mediaItems.find((m) => m.id === id);
          if (target) setExpandedView(target);
          else addToast('That original is no longer in the library.', 'info');
        }}
      />


      {/* Bulk Tag Dialog */}
      <BulkTagDialog
        open={bulkTagDialogOpen}
        onOpenChange={setBulkTagDialogOpen}
        allTags={allTags}
        selectedMediaCount={selectedMediaIds.size}
        onApplyTags={handleBulkTagApply}
      />

      {/* Bulk Upload Dialog */}
      <BulkUploadDialog
        open={bulkUploadDialogOpen}
        onOpenChange={setBulkUploadDialogOpen}
        files={pendingUploadFiles}
        onUpload={handleBulkUpload}
        existingTags={allTags}
        albums={isUploaderOnly ? [] : albums}
        onCreateAlbum={isUploaderOnly ? undefined : createAlbum}
      />

      {/* Move to Folder Dialog */}
      <MoveToFolderDialog
        open={moveToFolderOpen}
        onOpenChange={setMoveToFolderOpen}
        folders={folders}
        onMove={handleMoveToFolder}
        onCopy={handleCopyToFolder}
        selectedCount={selectedMediaIds.size}
        allowCopy={true}
      />

      {/* Password Dialog */}
      <PasswordDialog
        open={passwordDialogState.open}
        onOpenChange={(isOpen) => { if (!isOpen) setPasswordDialogState({open: false, description: '', action: null}); }}
        description={passwordDialogState.description}
        onConfirm={handlePasswordConfirm}
        variant="destructive"
        confirmLabel="Delete"
      />

      {/* Comparison View */}
      {showComparison && comparisonItems.length >= 2 && (
        <MediaComparisonView
          items={comparisonItems}
          onClose={() => { setShowComparison(false); setComparisonItems([]); }}
        />
      )}

      {/* Honest waiting progress indicator for active uploads & ZIP downloads */}
      <HonestProgressBar progress={progressState} />
    </div>
  );
}

