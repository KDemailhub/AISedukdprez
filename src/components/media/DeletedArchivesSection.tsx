import { signMediaUrls } from '@/lib/mediaUrl';
import { useState, useEffect, useCallback, forwardRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useLicense } from '@/contexts/LicenseContext';
import { useToastContext } from '@/hooks/useToast.tsx';
import { 
  Trash2, RotateCcw, Check, CheckSquare, Square, X, Image, Video, FileText, 
  AlertTriangle, Loader2, Calendar, User, Link2, BookOpen, ChevronDown, ChevronRight, Info
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { PasswordDialog } from '@/components/ui/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

interface DeletedMediaItem {
  id: string;
  name: string;
  display_name: string;
  type: string;
  storage_path: string;
  public_url: string | null;
  file_size: number | null;
  admin_name: string | null;
  deleted_at: string | null;
  deleted_by: string | null;
  created_at: string;
  url?: string;
  tags?: string[];
  inUse?: boolean;
}

interface DeletedCourse {
  id: string;
  title: string;
  description: string | null;
  admin_name: string | null;
  deleted_at: string | null;
  deleted_by: string | null;
  topic_count?: number;
}

interface DeletedTopic {
  id: string;
  title: string;
  course_id: string;
  course_title?: string;
  admin_name: string | null;
  deleted_at: string | null;
  deleted_by: string | null;
}

interface UsageInfo {
  courses: string[];
  albums: string[];
  kbEntries: string[];
  sentenceLinks: string[];
}

export const DeletedArchivesSection = forwardRef<HTMLDivElement>(function DeletedArchivesSection(_props, ref) {
  const { isSuperAdmin, verifyPassword } = useLicense();
  const { addToast } = useToastContext();
  const [items, setItems] = useState<DeletedMediaItem[]>([]);
  const [deletedCourses, setDeletedCourses] = useState<DeletedCourse[]>([]);
  const [deletedTopics, setDeletedTopics] = useState<DeletedTopic[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isRestoring, setIsRestoring] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [referencedIds, setReferencedIds] = useState<Set<string>>(new Set());
  const [usageCache, setUsageCache] = useState<Record<string, UsageInfo>>({});
  const [showCourses, setShowCourses] = useState(true);
  const [showTopics, setShowTopics] = useState(true);
  const [showMedia, setShowMedia] = useState(true);
  const [coursePermDeleteId, setCoursePermDeleteId] = useState<string | null>(null);
  const [topicPermDeleteId, setTopicPermDeleteId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'media' | 'courses' | 'topics'>('media');
  const [isUnlinking, setIsUnlinking] = useState(false);

  const fetchDeletedMedia = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await (supabase as any)
        .from('media_items')
        .select('*')
        .eq('is_deleted', true)
        .order('deleted_at', { ascending: false });

      if (error) throw error;

      const ids = (data || []).map((d: any) => d.id);
      let tagsMap: Record<string, string[]> = {};
      const refSet = new Set<string>();

      if (ids.length > 0) {
        const [tagsResult, topicMediaResult, sentenceLinksResult, albumMediaResult] = await Promise.all([
          supabase.from('media_tags').select('media_id, tag').in('media_id', ids),
          supabase.from('topic_media').select('media_id').in('media_id', ids),
          supabase.from('sentence_media_links').select('media_id').in('media_id', ids),
          supabase.from('album_media').select('media_id').in('media_id', ids),
        ]);

        if (tagsResult.data) {
          for (const t of tagsResult.data) {
            if (!tagsMap[t.media_id]) tagsMap[t.media_id] = [];
            tagsMap[t.media_id].push(t.tag);
          }
        }
        for (const row of (topicMediaResult.data || [])) refSet.add(row.media_id);
        for (const row of (sentenceLinksResult.data || [])) refSet.add(row.media_id);
        for (const row of (albumMediaResult.data || [])) refSet.add(row.media_id);
      }

      setReferencedIds(refSet);

      const signed = await signMediaUrls((data || []).map((i: any) => i.storage_path));
      const enriched = (data || []).map((item: any) => {
        const url = signed.get(item.storage_path) || item.public_url || '';
        return { ...item, url, tags: tagsMap[item.id] || [], inUse: refSet.has(item.id) };
      });

      setItems(enriched);
    } catch (err) {
      console.error('Error fetching deleted media:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchDeletedCourses = useCallback(async () => {
    try {
      const { data: coursesData } = await (supabase as any)
        .from('courses')
        .select('id, title, description, admin_name, deleted_at, deleted_by')
        .eq('is_deleted', true)
        .order('deleted_at', { ascending: false });

      if (coursesData && coursesData.length > 0) {
        // Get topic counts for each deleted course
        const courseIds = coursesData.map((c: any) => c.id);
        const { data: topics } = await (supabase as any)
          .from('topics')
          .select('course_id')
          .in('course_id', courseIds);

        const topicCounts: Record<string, number> = {};
        for (const t of (topics || [])) {
          topicCounts[t.course_id] = (topicCounts[t.course_id] || 0) + 1;
        }

        setDeletedCourses(coursesData.map((c: any) => ({
          ...c,
          topic_count: topicCounts[c.id] || 0,
        })));
      } else {
        setDeletedCourses([]);
      }
    } catch (err) {
      console.error('Error fetching deleted courses:', err);
    }
  }, []);

  const fetchDeletedTopics = useCallback(async () => {
    try {
      const { data: topicsData } = await (supabase as any)
        .from('topics')
        .select('id, title, course_id, admin_name, deleted_at, deleted_by')
        .eq('is_deleted', true)
        .order('deleted_at', { ascending: false });

      if (topicsData && topicsData.length > 0) {
        // Get course titles
        const courseIds = [...new Set(topicsData.map((t: any) => t.course_id))];
        const { data: courses } = await (supabase as any)
          .from('courses')
          .select('id, title')
          .in('id', courseIds);

        const courseMap: Record<string, string> = {};
        for (const c of (courses || [])) courseMap[c.id] = c.title;

        setDeletedTopics(topicsData.map((t: any) => ({
          ...t,
          course_title: courseMap[t.course_id] || 'Unknown Course',
        })));
      } else {
        setDeletedTopics([]);
      }
    } catch (err) {
      console.error('Error fetching deleted topics:', err);
    }
  }, []);

  useEffect(() => {
    if (isSuperAdmin) {
      fetchDeletedMedia();
      fetchDeletedCourses();
      fetchDeletedTopics();
    }
  }, [isSuperAdmin, fetchDeletedMedia, fetchDeletedCourses, fetchDeletedTopics]);

  // Fetch usage details for a specific media item
  const fetchUsageInfo = async (mediaId: string): Promise<UsageInfo> => {
    if (usageCache[mediaId]) return usageCache[mediaId];

    const [topicMediaRes, albumMediaRes, kbRes, sentenceRes] = await Promise.all([
      supabase.from('topic_media').select('topic_id').eq('media_id', mediaId),
      supabase.from('album_media').select('album_id').eq('media_id', mediaId),
      (supabase as any).from('knowledge_resources').select('id, resource_type').eq('resource_id', mediaId).eq('resource_type', 'media'),
      supabase.from('sentence_media_links').select('topic_id').eq('media_id', mediaId),
    ]);

    const courses: string[] = [];
    const albums: string[] = [];
    const kbEntries: string[] = [];
    const sentenceLinks: string[] = [];

    // Resolve topic → course names
    if (topicMediaRes.data && topicMediaRes.data.length > 0) {
      const topicIds = topicMediaRes.data.map(t => t.topic_id);
      const { data: topics } = await (supabase as any).from('topics').select('id, title, course_id').in('id', topicIds);
      if (topics) {
        const courseIds = [...new Set(topics.map((t: any) => t.course_id))];
        const { data: courseData } = await (supabase as any).from('courses').select('id, title').in('id', courseIds);
        const cMap: Record<string, string> = {};
        for (const c of (courseData || [])) cMap[c.id] = c.title;
        for (const t of topics) {
          courses.push(`${cMap[t.course_id] || 'Unknown'} → ${t.title}`);
        }
      }
    }

    // Albums
    if (albumMediaRes.data && albumMediaRes.data.length > 0) {
      const albumIds = albumMediaRes.data.map(a => a.album_id);
      const { data: albumData } = await supabase.from('albums').select('id, name').in('id', albumIds);
      for (const a of (albumData || [])) albums.push(a.name);
    }

    // KB entries
    if (kbRes.data && kbRes.data.length > 0) {
      kbEntries.push(`${kbRes.data.length} KB reference(s)`);
    }

    // Sentence links
    if (sentenceRes.data && sentenceRes.data.length > 0) {
      const topicIds = [...new Set(sentenceRes.data.map(s => s.topic_id))];
      const { data: topics } = await (supabase as any).from('topics').select('id, title').in('id', topicIds);
      for (const t of (topics || [])) sentenceLinks.push(`Podcast: ${t.title}`);
    }

    const info = { courses, albums, kbEntries, sentenceLinks };
    setUsageCache(prev => ({ ...prev, [mediaId]: info }));
    return info;
  };

  const handleRestore = async () => {
    if (selectedIds.size === 0) return;
    setIsRestoring(true);
    try {
      for (const id of selectedIds) {
        await (supabase as any)
          .from('media_items')
          .update({ is_deleted: false, deleted_at: null, deleted_by: null })
          .eq('id', id);
      }
      const count = selectedIds.size;
      setSelectedIds(new Set());
      await fetchDeletedMedia();
      addToast(`Restored ${count} item(s)`, 'success');
    } catch {
      addToast('Failed to restore items', 'error');
    } finally {
      setIsRestoring(false);
    }
  };

  const restoreCourse = async (courseId: string) => {
    try {
      await (supabase as any)
        .from('courses')
        .update({ is_deleted: false, deleted_at: null, deleted_by: null })
        .eq('id', courseId);
      // Also restore topics belonging to this course
      await (supabase as any)
        .from('topics')
        .update({ is_deleted: false, deleted_at: null, deleted_by: null })
        .eq('course_id', courseId)
        .eq('is_deleted', true);
      addToast('Course restored with its topics', 'success');
      fetchDeletedCourses();
      fetchDeletedTopics();
    } catch {
      addToast('Failed to restore course', 'error');
    }
  };

  const restoreTopic = async (topicId: string) => {
    try {
      await (supabase as any)
        .from('topics')
        .update({ is_deleted: false, deleted_at: null, deleted_by: null })
        .eq('id', topicId);
      addToast('Topic restored', 'success');
      fetchDeletedTopics();
    } catch {
      addToast('Failed to restore topic', 'error');
    }
  };

  // Permanently delete a course and its topics
  const handlePermDeleteCourseConfirm = async (password: string) => {
    const courseId = coursePermDeleteId;
    setCoursePermDeleteId(null);
    if (!(await verifyPassword(password))) {
      addToast('Incorrect Access Code — deletion denied', 'error');
      return;
    }
    if (!courseId) return;
    try {
      // Delete topics belonging to this course first
      await (supabase as any).from('course_kb_links').delete().eq('course_id', courseId);
      await (supabase as any).from('topics').delete().eq('course_id', courseId);
      await (supabase as any).from('courses').delete().eq('id', courseId);
      addToast('Course permanently deleted', 'success');
      fetchDeletedCourses();
      fetchDeletedTopics();
    } catch {
      addToast('Failed to permanently delete course', 'error');
    }
  };

  // Permanently delete a single topic
  const handlePermDeleteTopicConfirm = async (password: string) => {
    const topicId = topicPermDeleteId;
    setTopicPermDeleteId(null);
    if (!(await verifyPassword(password))) {
      addToast('Incorrect Access Code — deletion denied', 'error');
      return;
    }
    if (!topicId) return;
    try {
      // Clean up related data
      await supabase.from('topic_media').delete().eq('topic_id', topicId);
      await supabase.from('sentence_media_links').delete().eq('topic_id', topicId);
      await (supabase as any).from('topics').delete().eq('id', topicId);
      addToast('Topic permanently deleted', 'success');
      fetchDeletedTopics();
    } catch {
      addToast('Failed to permanently delete topic', 'error');
    }
  };

  const [permDeleteDialog, setPermDeleteDialog] = useState(false);

  const handlePermanentDelete = async () => {
    if (selectedIds.size === 0) return;
    const inUseSelected = Array.from(selectedIds).filter(id => referencedIds.has(id));
    if (inUseSelected.length > 0) {
      addToast(
        `Cannot permanently delete — ${inUseSelected.length} item(s) are still linked to active courses, topics, or albums. Restore or unlink them first.`,
        'error'
      );
      return;
    }
    setPermDeleteDialog(true);
  };

  const handlePermDeleteConfirm = async (password: string) => {
    setPermDeleteDialog(false);
    if (!(await verifyPassword(password))) {
      addToast('Incorrect Access Code — deletion denied', 'error');
      return;
    }

    const ids = Array.from(selectedIds);
    const [topicCheck, sentenceCheck, albumCheck] = await Promise.all([
      supabase.from('topic_media').select('media_id').in('media_id', ids),
      supabase.from('sentence_media_links').select('media_id').in('media_id', ids),
      supabase.from('album_media').select('media_id').in('media_id', ids),
    ]);
    const stillReferenced = new Set<string>();
    for (const r of [...(topicCheck.data || []), ...(sentenceCheck.data || []), ...(albumCheck.data || [])]) {
      stillReferenced.add(r.media_id);
    }
    const safeIds = ids.filter(id => !stillReferenced.has(id));
    if (safeIds.length === 0) {
      addToast('All selected items are still referenced by active content. Cannot delete.', 'error');
      return;
    }
    if (safeIds.length < ids.length) {
      addToast(`${ids.length - safeIds.length} item(s) skipped — still linked to active content`, 'info');
    }

    setIsDeleting(true);
    try {
      const itemsToDelete = items.filter(m => safeIds.includes(m.id));

      // Step 1: Delete files from native storage.
      for (const item of itemsToDelete) {
        await supabase.storage.from('media').remove([item.storage_path]);
      }

      const successIds = safeIds;

      if (successIds.length > 0) {
        // Step 2: Remove all DB references
        await supabase.from('media_tags').delete().in('media_id', successIds);
        await (supabase as any).from('media_folder_items').delete().in('media_id', successIds);
        await supabase.from('album_media').delete().in('media_id', successIds);
        await supabase.from('topic_media').delete().in('media_id', successIds);
        await supabase.from('sentence_media_links').delete().in('media_id', successIds);
        for (const id of successIds) {
          await supabase.from('media_items').delete().eq('id', id);
        }

        addToast(`Permanently deleted ${successIds.length} item(s)`, 'success');
      }

      setSelectedIds(new Set());
      await fetchDeletedMedia();
    } catch {
      addToast('Failed to permanently delete items', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  /**
   * Detach archived media from every active reference (topics, podcast
   * sentence links, albums, folders) so it becomes safe to delete for good.
   */
  const unlinkMedia = async (ids: string[]) => {
    if (!ids.length) return;
    setIsUnlinking(true);
    try {
      await supabase.from('topic_media').delete().in('media_id', ids);
      await supabase.from('sentence_media_links').delete().in('media_id', ids);
      await supabase.from('album_media').delete().in('media_id', ids);
      setUsageCache((prev) => {
        const next = { ...prev };
        for (const id of ids) delete next[id];
        return next;
      });
      await fetchDeletedMedia();
      addToast(`Unlinked ${ids.length} item(s) — they can now be deleted`, 'success');
    } catch {
      addToast('Failed to unlink media', 'error');
    } finally {
      setIsUnlinking(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelectedIds(new Set(items.map(i => i.id)));
  const deselectAll = () => setSelectedIds(new Set());
  const allSelected = selectedIds.size === items.length && items.length > 0;
  const selectedInUseCount = Array.from(selectedIds).filter(id => referencedIds.has(id)).length;

  if (!isSuperAdmin) {
    return (
      <div className="flex items-center justify-center h-32 text-muted-foreground">
        <AlertTriangle className="h-5 w-5 mr-2" />
        SuperAdmin access required
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-32">
        <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary"></div>
      </div>
    );
  }

  const inUseCount = items.filter(i => i.inUse).length;
  const totalDeleted = items.length + deletedCourses.length + deletedTopics.length;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Trash2 className="h-5 w-5 text-destructive" />
          <h2 className="text-lg font-semibold">Deleted Archives</h2>
          <span className="text-sm text-muted-foreground">({totalDeleted} total)</span>
          {inUseCount > 0 && (
            <Badge variant="secondary" className="gap-1 text-xs">
              <Link2 className="h-3 w-3" />
              {inUseCount} media in use
            </Badge>
          )}
        </div>
      </div>

      {/* Category tabs — keeps every archive type one click away */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-muted/50 border border-border/50">
        {([
          { id: 'media' as const, label: 'Media', icon: Image, count: items.length },
          { id: 'courses' as const, label: 'Courses', icon: BookOpen, count: deletedCourses.length },
          { id: 'topics' as const, label: 'Topics', icon: FileText, count: deletedTopics.length },
        ]).map(({ id, label, icon: Icon, count }) => (
          <button
            key={id}
            onClick={() => setActiveTab(id)}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm transition-colors',
              activeTab === id
                ? 'bg-background shadow-sm text-foreground font-medium'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
            <span className="text-xs text-muted-foreground">({count})</span>
          </button>
        ))}
      </div>

      {/* Deleted Courses Section */}
      {activeTab === 'courses' && (
        <div className="space-y-2">
          <button onClick={() => setShowCourses(!showCourses)}
            className="flex items-center gap-2 text-sm font-medium hover:text-primary transition-colors">
            {showCourses ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            <BookOpen className="h-4 w-4 text-destructive" />
            Deleted Courses ({deletedCourses.length})
          </button>
          {deletedCourses.length === 0 && (
            <p className="text-sm text-muted-foreground py-8 text-center">No deleted courses</p>
          )}
          {showCourses && (
            <div className="space-y-2 sm:ml-6 max-h-[52vh] overflow-y-auto pr-1">
              {deletedCourses.map(course => (
                <div key={course.id} className="flex items-center gap-3 p-3 rounded-lg bg-muted/30 border border-border/30">
                  <BookOpen className="h-4 w-4 text-destructive flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{course.title}</p>
                    <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                      {course.topic_count != null && <span>{course.topic_count} topics</span>}
                      {course.deleted_by && <span className="flex items-center gap-0.5"><User className="h-2.5 w-2.5" />{course.deleted_by}</span>}
                      {course.deleted_at && <span className="flex items-center gap-0.5"><Calendar className="h-2.5 w-2.5" />{new Date(course.deleted_at).toLocaleDateString()}</span>}
                      {course.admin_name && <Badge variant="secondary" className="text-[9px] px-1 py-0">{course.admin_name}</Badge>}
                    </div>
                  </div>
                  <button onClick={() => restoreCourse(course.id)}
                    className="flex items-center gap-1 px-2 py-1 text-xs rounded bg-primary hover:bg-primary/90 text-primary-foreground transition-colors min-h-[44px] sm:min-h-0 flex-shrink-0">
                    <RotateCcw className="h-3 w-3" /> <span className="hidden sm:inline">Restore</span>
                  </button>
                  <button onClick={() => setCoursePermDeleteId(course.id)}
                    className="flex items-center gap-1 px-2 py-1 text-xs rounded bg-destructive hover:bg-destructive/90 text-destructive-foreground transition-colors min-h-[44px] sm:min-h-0 flex-shrink-0">
                    <Trash2 className="h-3 w-3" /> <span className="hidden sm:inline">Delete</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {activeTab === 'topics' && (
        <div className="space-y-2">
          <button onClick={() => setShowTopics(!showTopics)}
            className="flex items-center gap-2 text-sm font-medium hover:text-primary transition-colors">
            {showTopics ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            <FileText className="h-4 w-4 text-destructive" />
            Deleted Topics ({deletedTopics.length})
          </button>
          {deletedTopics.length === 0 && (
            <p className="text-sm text-muted-foreground py-8 text-center">No deleted topics</p>
          )}
          {showTopics && (
            <div className="space-y-2 sm:ml-6 max-h-[52vh] overflow-y-auto pr-1">
              {deletedTopics.map(topic => (
                <div key={topic.id} className="flex items-center gap-3 p-3 rounded-lg bg-muted/30 border border-border/30">
                  <FileText className="h-4 w-4 text-destructive flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{topic.title}</p>
                    <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                      <span>Course: {topic.course_title}</span>
                      {topic.deleted_by && <span className="flex items-center gap-0.5"><User className="h-2.5 w-2.5" />{topic.deleted_by}</span>}
                      {topic.deleted_at && <span className="flex items-center gap-0.5"><Calendar className="h-2.5 w-2.5" />{new Date(topic.deleted_at).toLocaleDateString()}</span>}
                    </div>
                  </div>
                  <button onClick={() => restoreTopic(topic.id)}
                    className="flex items-center gap-1 px-2 py-1 text-xs rounded bg-primary hover:bg-primary/90 text-primary-foreground transition-colors min-h-[44px] sm:min-h-0 flex-shrink-0">
                    <RotateCcw className="h-3 w-3" /> <span className="hidden sm:inline">Restore</span>
                  </button>
                  <button onClick={() => setTopicPermDeleteId(topic.id)}
                    className="flex items-center gap-1 px-2 py-1 text-xs rounded bg-destructive hover:bg-destructive/90 text-destructive-foreground transition-colors min-h-[44px] sm:min-h-0 flex-shrink-0">
                    <Trash2 className="h-3 w-3" /> <span className="hidden sm:inline">Delete</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Deleted Media Section */}
      <div className={cn('space-y-2', activeTab !== 'media' && 'hidden')}>
        <button onClick={() => setShowMedia(!showMedia)}
          className="flex items-center gap-2 text-sm font-medium hover:text-primary transition-colors">
          {showMedia ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          <Image className="h-4 w-4 text-destructive" />
          Deleted Media ({items.length})
        </button>

        {showMedia && (
          <>
            {/* Selection bar */}
            {items.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4 px-3 py-2 rounded-lg bg-muted/50 border border-border/50">
                <div className="flex items-center gap-2 sm:gap-3">
                  <button
                    onClick={allSelected ? deselectAll : selectAll}
                    className="flex items-center gap-1.5 sm:gap-2 text-sm hover:text-primary transition-colors min-h-[44px] sm:min-h-0"
                  >
                    {allSelected ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
                    <span className="hidden sm:inline">{allSelected ? 'Deselect All' : 'Select All'}</span>
                  </button>
                  {selectedIds.size > 0 && (
                    <span className="text-xs sm:text-sm text-muted-foreground">
                      {selectedIds.size}/{items.length}
                      {selectedInUseCount > 0 && (
                        <span className="text-destructive ml-1 hidden sm:inline">({selectedInUseCount} in use)</span>
                      )}
                    </span>
                  )}
                </div>
                {selectedIds.size > 0 && (
                  <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                    <button onClick={handleRestore} disabled={isRestoring}
                      className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-sm transition-colors disabled:opacity-50 min-h-[44px] sm:min-h-0">
                      {isRestoring ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                      <span className="hidden sm:inline">Restore</span>
                    </button>
                    {selectedInUseCount > 0 && (
                      <button onClick={() => unlinkMedia(Array.from(selectedIds).filter(id => referencedIds.has(id)))}
                        disabled={isUnlinking}
                        title="Detach the selected media from courses, podcasts and albums so they can be deleted"
                        className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg border border-border/60 hover:bg-muted text-sm transition-colors disabled:opacity-50 min-h-[44px] sm:min-h-0">
                        {isUnlinking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
                        <span className="hidden sm:inline">Unlink ({selectedInUseCount})</span>
                      </button>
                    )}
                    <button onClick={handlePermanentDelete} disabled={isDeleting || selectedInUseCount === selectedIds.size}
                      title={selectedInUseCount === selectedIds.size ? 'All selected items are linked to active content' : undefined}
                      className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg bg-destructive hover:bg-destructive/90 text-destructive-foreground text-sm transition-colors disabled:opacity-50 min-h-[44px] sm:min-h-0">
                      {isDeleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                      <span className="hidden sm:inline">Permanently Delete</span>
                    </button>
                    <button onClick={deselectAll} className="p-1.5 hover:bg-muted rounded transition-colors min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center" title="Clear selection">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Items grid */}
            {items.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                <Trash2 className="h-12 w-12 mb-3 opacity-30" />
                <p>No deleted media items</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 max-h-[58vh] overflow-y-auto pr-1">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className={cn(
                      'group relative rounded-xl overflow-hidden bg-muted border transition-all cursor-pointer',
                      selectedIds.has(item.id) && 'ring-2 ring-primary border-primary',
                      item.inUse
                        ? 'border-yellow-500/50 hover:border-yellow-500'
                        : 'border-border hover:border-primary/50'
                    )}
                    onClick={() => toggleSelect(item.id)}
                  >
                    {/* Selection checkbox */}
                    <div className={cn(
                      'absolute top-1.5 left-1.5 z-10 transition-opacity',
                      selectedIds.size > 0 || selectedIds.has(item.id) ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    )}>
                      <div className={cn(
                        'w-5 h-5 rounded border-2 flex items-center justify-center transition-colors',
                        selectedIds.has(item.id) ? 'bg-primary border-primary' : 'bg-background/80 border-border hover:border-primary'
                      )}>
                        {selectedIds.has(item.id) && <Check className="h-3 w-3 text-primary-foreground" />}
                      </div>
                    </div>

                    {/* Badges */}
                    <div className="absolute top-1.5 right-1.5 z-10 flex flex-col gap-0.5 items-end">
                      <span className="text-[9px] bg-destructive/80 text-destructive-foreground px-1.5 py-0.5 rounded font-medium">
                        Deleted
                      </span>
                      {item.inUse && (
                        <UsagePopover mediaId={item.id} fetchUsageInfo={fetchUsageInfo}>
                          <span className="text-[9px] bg-yellow-500/90 text-black px-1.5 py-0.5 rounded font-medium flex items-center gap-0.5 cursor-help"
                            onClick={e => e.stopPropagation()}>
                            <Link2 className="h-2.5 w-2.5" />
                            In Use
                            <Info className="h-2 w-2 ml-0.5" />
                          </span>
                        </UsagePopover>
                      )}
                      {item.inUse && (
                        <button
                          onClick={(e) => { e.stopPropagation(); void unlinkMedia([item.id]); }}
                          disabled={isUnlinking}
                          title="Unlink from all active content"
                          className="text-[9px] bg-background/90 border border-border px-1.5 py-0.5 rounded font-medium flex items-center gap-0.5 hover:bg-muted disabled:opacity-50"
                        >
                          <Link2 className="h-2.5 w-2.5" /> Unlink
                        </button>
                      )}
                    </div>

                    <div className={cn('aspect-square overflow-hidden', item.inUse ? 'opacity-75' : 'opacity-60')}>
                      {item.type === 'image' ? (
                        <img src={item.url} alt={item.display_name} className="w-full h-full object-cover" loading="lazy" />
                      ) : item.type === 'video' ? (
                        <div className="relative w-full h-full">
                          <video src={item.url} className="w-full h-full object-cover" />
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

                    <div className="p-1.5 space-y-0.5">
                      <p className="text-[10px] text-muted-foreground truncate">{item.display_name}</p>
                      <div className="flex items-center gap-1 text-[9px] text-muted-foreground">
                        {item.deleted_by && (
                          <span className="flex items-center gap-0.5">
                            <User className="h-2.5 w-2.5" />{item.deleted_by}
                          </span>
                        )}
                        {item.deleted_at && (
                          <span className="flex items-center gap-0.5">
                            <Calendar className="h-2.5 w-2.5" />{new Date(item.deleted_at).toLocaleDateString()}
                          </span>
                        )}
                      </div>
                      {item.tags && item.tags.length > 0 && (
                        <div className="flex flex-wrap gap-0.5">
                          {item.tags.slice(0, 2).map((tag, i) => (
                            <span key={i} className="text-[9px] bg-primary/20 text-primary px-1 rounded">{tag}</span>
                          ))}
                          {item.tags.length > 2 && <span className="text-[9px] text-muted-foreground">+{item.tags.length - 2}</span>}
                        </div>
                      )}
                      {item.admin_name && (
                        <span className="text-[9px] bg-accent/20 text-accent-foreground px-1 rounded">{item.admin_name}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <PasswordDialog
        open={permDeleteDialog}
        onOpenChange={(isOpen) => { if (!isOpen) setPermDeleteDialog(false); }}
        description={`Enter your Master Access Code (or type DELETE if none is set) to PERMANENTLY delete ${selectedIds.size} item(s). This cannot be undone!`}
        onConfirm={handlePermDeleteConfirm}
        variant="destructive"
        confirmLabel="Permanently Delete"
      />

      <PasswordDialog
        open={!!coursePermDeleteId}
        onOpenChange={(isOpen) => { if (!isOpen) setCoursePermDeleteId(null); }}
        description="Enter your Master Access Code (or type DELETE if none is set) to PERMANENTLY delete this course and all its topics. This cannot be undone!"
        onConfirm={handlePermDeleteCourseConfirm}
        variant="destructive"
        confirmLabel="Permanently Delete Course"
      />

      <PasswordDialog
        open={!!topicPermDeleteId}
        onOpenChange={(isOpen) => { if (!isOpen) setTopicPermDeleteId(null); }}
        description="Enter your Master Access Code (or type DELETE if none is set) to PERMANENTLY delete this topic. This cannot be undone!"
        onConfirm={handlePermDeleteTopicConfirm}
        variant="destructive"
        confirmLabel="Permanently Delete Topic"
      />
    </div>
  );
});

// Usage detail popover component
function UsagePopover({ mediaId, fetchUsageInfo, children }: {
  mediaId: string;
  fetchUsageInfo: (id: string) => Promise<UsageInfo>;
  children: React.ReactNode;
}) {
  const [info, setInfo] = useState<UsageInfo | null>(null);
  const [loading, setLoading] = useState(false);

  const handleOpen = async (open: boolean) => {
    if (open && !info) {
      setLoading(true);
      const data = await fetchUsageInfo(mediaId);
      setInfo(data);
      setLoading(false);
    }
  };

  return (
    <Popover onOpenChange={handleOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-64 p-3 text-xs" side="left" align="start">
        <p className="font-medium mb-2">Used in:</p>
        {loading ? (
          <div className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" /> Loading...
          </div>
        ) : info ? (
          <div className="space-y-1.5">
            {info.courses.length > 0 && (
              <div>
                <p className="text-muted-foreground font-medium">Courses/Topics:</p>
                {info.courses.map((c, i) => <p key={i} className="ml-2">{c}</p>)}
              </div>
            )}
            {info.albums.length > 0 && (
              <div>
                <p className="text-muted-foreground font-medium">Albums:</p>
                {info.albums.map((a, i) => <p key={i} className="ml-2">{a}</p>)}
              </div>
            )}
            {info.kbEntries.length > 0 && (
              <div>
                <p className="text-muted-foreground font-medium">Knowledge Base:</p>
                {info.kbEntries.map((k, i) => <p key={i} className="ml-2">{k}</p>)}
              </div>
            )}
            {info.sentenceLinks.length > 0 && (
              <div>
                <p className="text-muted-foreground font-medium">Podcast Links:</p>
                {info.sentenceLinks.map((s, i) => <p key={i} className="ml-2">{s}</p>)}
              </div>
            )}
            {info.courses.length === 0 && info.albums.length === 0 && info.kbEntries.length === 0 && info.sentenceLinks.length === 0 && (
              <p className="text-muted-foreground">No active references found</p>
            )}
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
