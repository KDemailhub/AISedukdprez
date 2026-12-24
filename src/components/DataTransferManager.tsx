import { useState, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToastContext } from '@/hooks/useToast.tsx';
import { useWorkspaceUserId } from '@/hooks/useWorkspaceUserId';
import { useAuth } from '@/hooks/useAuth';
import { Download, Upload, Loader2, CloudDownload, CloudUpload, Calendar, FileJson, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { saveAs } from 'file-saver';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import { getAdminName, getLicenseFromSession } from '@/lib/license';
import { applyAdminFilter } from '@/lib/adminFilter';

interface ExportData {
  version: string;
  exportedAt: string;
  userId: string;
  adminName?: string | null;
  courses: any[];
  topics: any[];
  mediaItems: any[];
  mediaTags: any[];
  topicMedia: any[];
  sentenceMediaLinks: any[];
  albums: any[];
  albumMedia: any[];
  mediaFolders: any[];
  mediaFolderItems: any[];
}

type ImportMode = 'merge' | 'replace';

async function fetchAllPaginated<T>(table: string, select = '*', filter?: (q: any) => any): Promise<T[]> {
  const pageSize = 1000;
  let from = 0;
  const out: T[] = [];
  while (true) {
    let q = (supabase as any)
      .from(table)
      .select(select)
      .range(from, from + pageSize - 1);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw error;
    const chunk = (data ?? []) as T[];
    out.push(...chunk);
    if (chunk.length < pageSize) break;
    from += pageSize;
  }
  return out;
}

function generateUUID(): string {
  return crypto.randomUUID();
}

export function DataTransferManager() {
  const { addToast } = useToastContext();
  const { user } = useAuth();
  const { userId: workspaceUserId } = useWorkspaceUserId();
  const effectiveUserId = user?.id ?? workspaceUserId;

  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importStatus, setImportStatus] = useState('');
  const [importMode, setImportMode] = useState<ImportMode>('merge');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPreview, setImportPreview] = useState<ExportData | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ─── EXPORT (filtered by current admin) ───
  const handleExport = async () => {
    setExporting(true);
    try {
      const adminFilter = (q: any) => applyAdminFilter(q);

      const [courses, topics, mediaItems, mediaTags, topicMedia, sentenceMediaLinks, albums, albumMedia, mediaFolders, mediaFolderItems] = await Promise.all([
        fetchAllPaginated('courses', '*', adminFilter),
        fetchAllPaginated('topics', '*', adminFilter),
        fetchAllPaginated('media_items', '*', adminFilter),
        fetchAllPaginated('media_tags'),
        fetchAllPaginated('topic_media'),
        fetchAllPaginated('sentence_media_links'),
        fetchAllPaginated('albums', '*', adminFilter),
        fetchAllPaginated('album_media'),
        fetchAllPaginated('media_folders', '*', adminFilter),
        fetchAllPaginated('media_folder_items'),
      ]);

      // Filter relationship tables to only include records for exported entities
      const mediaIds = new Set((mediaItems as any[]).map(m => m.id));
      const courseIds = new Set((courses as any[]).map(c => c.id));
      const topicIds = new Set((topics as any[]).map(t => t.id));
      const albumIds = new Set((albums as any[]).map(a => a.id));
      const folderIds = new Set((mediaFolders as any[]).map(f => f.id));

      const filteredTags = (mediaTags as any[]).filter(t => mediaIds.has(t.media_id));
      const filteredTopicMedia = (topicMedia as any[]).filter(tm => mediaIds.has(tm.media_id) && topicIds.has(tm.topic_id));
      const filteredSentenceLinks = (sentenceMediaLinks as any[]).filter(sl => mediaIds.has(sl.media_id) && topicIds.has(sl.topic_id));
      const filteredAlbumMedia = (albumMedia as any[]).filter(am => albumIds.has(am.album_id) && mediaIds.has(am.media_id));
      const filteredFolderItems = (mediaFolderItems as any[]).filter(fi => folderIds.has(fi.folder_id) && mediaIds.has(fi.media_id));

      const license = getLicenseFromSession();
      const currentAdminName = getAdminName(license);

      const exportData: ExportData = {
        version: '3.0',
        exportedAt: new Date().toISOString(),
        userId: effectiveUserId,
        adminName: currentAdminName,
        courses,
        topics,
        mediaItems,
        mediaTags: filteredTags,
        topicMedia: filteredTopicMedia,
        sentenceMediaLinks: filteredSentenceLinks,
        albums,
        albumMedia: filteredAlbumMedia,
        mediaFolders,
        mediaFolderItems: filteredFolderItems,
      };

      const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
      const filename = `courseminds-export-${new Date().toISOString().split('T')[0]}.json`;
      saveAs(blob, filename);

      addToast('Data exported successfully', 'success');
      setExportOpen(false);
    } catch (err) {
      console.error('Export error:', err);
      addToast('Failed to export data', 'error');
    } finally {
      setExporting(false);
    }
  };

  // ─── IMPORT FILE SELECT ───
  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const data = JSON.parse(text) as ExportData;

      if (!data.courses || !data.topics) {
        addToast('Invalid backup file format', 'error');
        return;
      }

      setImportFile(file);
      setImportPreview(data);
    } catch {
      addToast('Failed to read file. Ensure it is a valid JSON backup.', 'error');
    }

    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // ─── IMPORT / MERGE with dedup + ID remapping ───
  const handleImport = async () => {
    if (!importPreview) return;
    setImporting(true);
    setImportProgress(0);
    const data = importPreview;
    const totalSteps = 10;
    let step = 0;

    const advance = (label: string) => {
      step++;
      setImportProgress(Math.round((step / totalSteps) * 100));
      setImportStatus(label);
    };

    try {
      const license = getLicenseFromSession();
      const currentAdminName = getAdminName(license);

      // Build ID remapping tables
      const courseIdMap = new Map<string, string>();
      const topicIdMap = new Map<string, string>();
      const mediaIdMap = new Map<string, string>();
      const albumIdMap = new Map<string, string>();
      const folderIdMap = new Map<string, string>();

      // If replace mode, delete existing data first (in dependency order)
      if (importMode === 'replace') {
        advance('Clearing existing data...');
        // Scope deletions to current admin only if adminName is set
        const deleteFilter = currentAdminName 
          ? (q: any) => q.eq('admin_name', currentAdminName)
          : (q: any) => q.neq('id', '00000000-0000-0000-0000-000000000000');
        
        // For relationship tables without admin_name, we need to delete by entity IDs
        // First get current admin's entity IDs
        const { data: adminMedia } = currentAdminName 
          ? await (supabase as any).from('media_items').select('id').eq('admin_name', currentAdminName)
          : await (supabase as any).from('media_items').select('id').neq('id', '00000000-0000-0000-0000-000000000000');
        const adminMediaIds = (adminMedia || []).map((m: any) => m.id);
        
        const { data: adminTopics } = currentAdminName
          ? await (supabase as any).from('topics').select('id').eq('admin_name', currentAdminName)
          : await (supabase as any).from('topics').select('id').neq('id', '00000000-0000-0000-0000-000000000000');
        const adminTopicIds = (adminTopics || []).map((t: any) => t.id);
        
        const { data: adminAlbums } = currentAdminName
          ? await (supabase as any).from('albums').select('id').eq('admin_name', currentAdminName)
          : await (supabase as any).from('albums').select('id').neq('id', '00000000-0000-0000-0000-000000000000');
        const adminAlbumIds = (adminAlbums || []).map((a: any) => a.id);
        
        const { data: adminFolders } = currentAdminName
          ? await (supabase as any).from('media_folders').select('id').eq('admin_name', currentAdminName)
          : await (supabase as any).from('media_folders').select('id').neq('id', '00000000-0000-0000-0000-000000000000');
        const adminFolderIds = (adminFolders || []).map((f: any) => f.id);

        // Delete relationship tables scoped to admin's entities
        if (adminTopicIds.length > 0) await supabase.from('sentence_media_links').delete().in('topic_id', adminTopicIds);
        if (adminAlbumIds.length > 0) await supabase.from('album_media').delete().in('album_id', adminAlbumIds);
        if (adminMediaIds.length > 0) {
          await supabase.from('topic_media').delete().in('media_id', adminMediaIds);
          await supabase.from('media_tags').delete().in('media_id', adminMediaIds);
        }
        if (adminFolderIds.length > 0) await supabase.from('media_folder_items').delete().in('folder_id', adminFolderIds);
        
        // Delete main tables scoped to admin
        await deleteFilter(supabase.from('media_folders').delete());
        await deleteFilter(supabase.from('topics').delete());
        await deleteFilter(supabase.from('courses').delete());
        await deleteFilter(supabase.from('albums').delete());
      } else {
        advance('Preparing merge...');
      }

      // 1. Import courses (generate new IDs)
      advance('Importing courses...');
      if (data.courses?.length) {
        for (const course of data.courses) {
          const newId = generateUUID();
          courseIdMap.set(course.id, newId);
          await (supabase as any).from('courses').insert({
            ...course,
            id: newId,
            user_id: effectiveUserId,
            admin_name: currentAdminName || course.admin_name || null,
          });
        }
      }

      // 2. Import topics (remap course_id)
      advance('Importing topics...');
      if (data.topics?.length) {
        for (const topic of data.topics) {
          const newId = generateUUID();
          topicIdMap.set(topic.id, newId);
          const newCourseId = courseIdMap.get(topic.course_id) || topic.course_id;
          await (supabase as any).from('topics').insert({
            ...topic,
            id: newId,
            course_id: newCourseId,
            user_id: effectiveUserId,
            admin_name: currentAdminName || topic.admin_name || null,
          });
        }
      }

      // 3. Import media_items (dedup by storage_path)
      advance('Importing media metadata...');
      if (data.mediaItems?.length) {
        for (const item of data.mediaItems) {
          // Check if a record with the same storage_path already exists
          const { data: existing } = await (supabase as any)
            .from('media_items')
            .select('id')
            .eq('storage_path', item.storage_path)
            .limit(1);

          if (existing && existing.length > 0) {
            // Map old ID to existing DB ID
            mediaIdMap.set(item.id, existing[0].id);
            // Update display_name and file_size
            await (supabase as any).from('media_items').update({
              display_name: item.display_name,
              file_size: item.file_size,
              admin_name: currentAdminName || item.admin_name || null,
            }).eq('id', existing[0].id);
          } else {
            // Insert new record with new ID
            const newId = generateUUID();
            mediaIdMap.set(item.id, newId);
            await (supabase as any).from('media_items').insert({
              ...item,
              id: newId,
              user_id: effectiveUserId,
              admin_name: currentAdminName || item.admin_name || null,
            });
          }
        }
      }

      // 4. Import media_tags (delete-and-reinsert per media_id)
      advance('Importing media tags...');
      if (data.mediaTags?.length) {
        // Group tags by media_id
        const tagsByMedia = new Map<string, string[]>();
        for (const t of data.mediaTags) {
          const newMediaId = mediaIdMap.get(t.media_id) || t.media_id;
          if (!tagsByMedia.has(newMediaId)) tagsByMedia.set(newMediaId, []);
          tagsByMedia.get(newMediaId)!.push(t.tag);
        }

        for (const [mediaId, tags] of tagsByMedia) {
          // Delete existing tags for this media
          await supabase.from('media_tags').delete().eq('media_id', mediaId);
          // Insert fresh tags
          const inserts = [...new Set(tags)].map(tag => ({ media_id: mediaId, tag }));
          if (inserts.length > 0) {
            await supabase.from('media_tags').insert(inserts);
          }
        }
      }

      // 5. Import topic_media (remap IDs)
      advance('Importing topic-media links...');
      if (data.topicMedia?.length) {
        for (const tm of data.topicMedia) {
          const newTopicId = topicIdMap.get(tm.topic_id) || tm.topic_id;
          const newMediaId = mediaIdMap.get(tm.media_id) || tm.media_id;
          await (supabase as any).from('topic_media').insert({
            id: generateUUID(),
            topic_id: newTopicId,
            media_id: newMediaId,
            sort_order: tm.sort_order || 0,
          });
        }
      }

      // 6. Import sentence_media_links (remap IDs)
      advance('Importing sentence-media links...');
      if (data.sentenceMediaLinks?.length) {
        for (const sml of data.sentenceMediaLinks) {
          const newTopicId = topicIdMap.get(sml.topic_id) || sml.topic_id;
          const newMediaId = mediaIdMap.get(sml.media_id) || sml.media_id;
          await (supabase as any).from('sentence_media_links').insert({
            id: generateUUID(),
            topic_id: newTopicId,
            media_id: newMediaId,
            sentence_index: sml.sentence_index,
            sentence_text: sml.sentence_text,
          });
        }
      }

      // 7. Import albums (new IDs, admin_name stamped)
      advance('Importing albums...');
      if (data.albums?.length) {
        for (const album of data.albums) {
          const newId = generateUUID();
          albumIdMap.set(album.id, newId);
          const newCoverMediaId = album.cover_media_id ? (mediaIdMap.get(album.cover_media_id) || album.cover_media_id) : null;
          await (supabase as any).from('albums').insert({
            ...album,
            id: newId,
            user_id: effectiveUserId,
            cover_media_id: newCoverMediaId,
            admin_name: currentAdminName || album.admin_name || null,
          });
        }
      }

      // 8. Import album_media (remap IDs)
      advance('Importing album-media links...');
      if (data.albumMedia?.length) {
        for (const am of data.albumMedia) {
          const newAlbumId = albumIdMap.get(am.album_id) || am.album_id;
          const newMediaId = mediaIdMap.get(am.media_id) || am.media_id;
          await (supabase as any).from('album_media').insert({
            id: generateUUID(),
            album_id: newAlbumId,
            media_id: newMediaId,
            sort_order: am.sort_order || 0,
          });
        }
      }

      // 9. Import media_folders (new IDs, admin_name stamped)
      advance('Importing folders...');
      if (data.mediaFolders?.length) {
        // Sort by depth (root folders first)
        const sorted = [...data.mediaFolders].sort((a, b) => {
          const depthA = a.parent_id ? 1 : 0;
          const depthB = b.parent_id ? 1 : 0;
          return depthA - depthB;
        });
        for (const folder of sorted) {
          const newId = generateUUID();
          folderIdMap.set(folder.id, newId);
          const newParentId = folder.parent_id ? (folderIdMap.get(folder.parent_id) || folder.parent_id) : null;
          await (supabase as any).from('media_folders').insert({
            ...folder,
            id: newId,
            parent_id: newParentId,
            user_id: effectiveUserId,
            admin_name: currentAdminName || folder.admin_name || null,
          });
        }
      }

      // 10. Import media_folder_items (remap IDs)
      advance('Importing folder items...');
      if (data.mediaFolderItems?.length) {
        for (const fi of data.mediaFolderItems) {
          const newFolderId = folderIdMap.get(fi.folder_id) || fi.folder_id;
          const newMediaId = mediaIdMap.get(fi.media_id) || fi.media_id;
          await (supabase as any).from('media_folder_items').insert({
            id: generateUUID(),
            folder_id: newFolderId,
            media_id: newMediaId,
          });
        }
      }

      setImportProgress(100);
      setImportStatus('Import complete!');
      addToast(`Data imported successfully (${importMode} mode)`, 'success');

      setTimeout(() => {
        window.location.reload();
      }, 1500);
    } catch (err) {
      console.error('Import error:', err);
      addToast(`Import failed: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
    } finally {
      setImporting(false);
    }
  };

  const resetImport = () => {
    setImportFile(null);
    setImportPreview(null);
    setImportProgress(0);
    setImportStatus('');
  };

  return (
    <>
      {/* Export Button */}
      <Dialog open={exportOpen} onOpenChange={setExportOpen}>
        <DialogTrigger asChild>
          <button className="flex items-center gap-2 px-3 py-2 text-sm rounded-lg hover:bg-muted transition-colors w-full">
            <CloudDownload className="h-4 w-4" />
            Export Data
          </button>
        </DialogTrigger>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CloudDownload className="h-5 w-5 text-primary" />
              Export All Data
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Download a complete JSON export of all your data including courses, topics, media metadata, tags, albums, folders, and all links.
            </p>
            <div className="p-3 bg-muted/50 rounded-lg space-y-2">
              <div className="flex items-center gap-2 text-sm">
                <Calendar className="h-4 w-4 text-primary" />
                <span>Courses, topics & content</span>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <FileJson className="h-4 w-4 text-primary" />
                <span>Media metadata, tags, albums & folders</span>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <Download className="h-4 w-4 text-primary" />
                <span>All links & sentence associations</span>
              </div>
            </div>
            <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-3">
              <p className="text-sm text-amber-600 dark:text-amber-400">
                <strong>Note:</strong> Media files are in cloud storage and not included. Only metadata and references are exported. Export is scoped to your admin context.
              </p>
            </div>
            <button
              onClick={handleExport}
              disabled={exporting}
              className="w-full py-2.5 rounded-lg bg-primary text-primary-foreground font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {exporting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Exporting...
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  Download Export
                </>
              )}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Import Button */}
      <Dialog open={importOpen} onOpenChange={(open) => {
        setImportOpen(open);
        if (!open) resetImport();
      }}>
        <DialogTrigger asChild>
          <button className="flex items-center gap-2 px-3 py-2 text-sm rounded-lg hover:bg-muted transition-colors w-full">
            <CloudUpload className="h-4 w-4" />
            Import Data
          </button>
        </DialogTrigger>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CloudUpload className="h-5 w-5 text-primary" />
              Import Data
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {!importPreview ? (
              <>
                <p className="text-sm text-muted-foreground">
                  Upload a previously exported JSON file to restore or merge your data. Media is deduplicated by storage path.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json"
                  onChange={handleFileSelect}
                  className="hidden"
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full py-8 rounded-lg border-2 border-dashed border-border hover:border-primary/50 transition-colors flex flex-col items-center gap-2 text-muted-foreground hover:text-foreground"
                >
                  <Upload className="h-8 w-8" />
                  <span className="text-sm font-medium">Click to select JSON file</span>
                </button>
              </>
            ) : importing ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                  {importStatus}
                </div>
                <Progress value={importProgress} className="h-2" />
                <p className="text-xs text-muted-foreground text-center">{importProgress}%</p>
              </div>
            ) : importProgress === 100 ? (
              <div className="flex flex-col items-center gap-3 py-4">
                <CheckCircle2 className="h-12 w-12 text-primary" />
                <p className="text-sm font-medium">Import complete! Reloading...</p>
              </div>
            ) : (
              <>
                {/* Preview */}
                <div className="p-3 bg-muted/50 rounded-lg space-y-1.5 text-sm">
                  <p className="font-medium">File Preview:</p>
                  <p className="text-muted-foreground">Exported: {new Date(importPreview.exportedAt).toLocaleString()}</p>
                  {importPreview.adminName && <p className="text-muted-foreground">Admin: {importPreview.adminName}</p>}
                  <p className="text-muted-foreground">{importPreview.courses?.length || 0} courses, {importPreview.topics?.length || 0} topics</p>
                  <p className="text-muted-foreground">{importPreview.mediaItems?.length || 0} media items, {importPreview.mediaTags?.length || 0} tags</p>
                  <p className="text-muted-foreground">{importPreview.albums?.length || 0} albums, {importPreview.mediaFolders?.length || 0} folders, {importPreview.sentenceMediaLinks?.length || 0} sentence links</p>
                </div>

                {/* Import Mode */}
                <div className="space-y-2">
                  <p className="text-sm font-medium">Import Mode:</p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setImportMode('merge')}
                      className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium border transition-colors ${
                        importMode === 'merge'
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background border-border hover:bg-muted'
                      }`}
                    >
                      Merge
                    </button>
                    <button
                      onClick={() => setImportMode('replace')}
                      className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium border transition-colors ${
                        importMode === 'replace'
                          ? 'bg-destructive text-destructive-foreground border-destructive'
                          : 'bg-background border-border hover:bg-muted'
                      }`}
                    >
                      Replace
                    </button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {importMode === 'merge'
                      ? 'Merge will add new data with fresh IDs and deduplicate media by storage path.'
                      : 'Replace will clear all existing data before importing.'}
                  </p>
                </div>

                {importMode === 'replace' && (
                  <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-3 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-destructive mt-0.5 flex-shrink-0" />
                    <p className="text-sm text-destructive">
                      <strong>Warning:</strong> Replace mode will permanently delete all existing course data before importing. This cannot be undone.
                    </p>
                  </div>
                )}

                <div className="flex gap-2">
                  <button
                    onClick={resetImport}
                    className="flex-1 py-2.5 rounded-lg border border-border font-medium text-sm transition-colors hover:bg-muted"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleImport}
                    className="flex-1 py-2.5 rounded-lg bg-primary text-primary-foreground font-medium text-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    <Upload className="h-4 w-4" />
                    {importMode === 'merge' ? 'Merge Data' : 'Replace & Import'}
                  </button>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
