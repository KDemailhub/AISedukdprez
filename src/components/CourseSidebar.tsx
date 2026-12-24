import { useState, useMemo, useCallback } from 'react';
import { isWriteRejected } from '@/lib/db/write';
import { useAppContext } from '@/contexts/AppContext';
import { useCourses, Course, Topic } from '@/hooks/useCourses';
import { useMedia } from '@/hooks/useMedia';
import { useLicense } from '@/contexts/LicenseContext';
import { useToastContext } from '@/hooks/useToast.tsx';
import { useHistoryContext } from '@/contexts/HistoryContext';
import { Plus, ChevronRight, ChevronDown, BookOpen, FileText, Trash2, Copy, Edit2, GripVertical, Check, X, ArrowRight, ChevronsUpDown, ChevronsDownUp, FileUp, Clipboard, Save, LayoutTemplate, Eye, EyeOff, MoreVertical, Languages } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { MoveTopicDialog } from './course/MoveTopicDialog';
import { ImportCourseDialog } from './course/ImportCourseDialog';
import { CourseTemplatesDialog } from './course/CourseTemplatesDialog';
import { CourseLanguagesDialog } from './podcast/CourseLanguagesDialog';
import { useCourseTemplates } from '@/hooks/useCourseTemplates';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

interface CourseSidebarProps {
  onTopicSelect?: () => void;
}

export function CourseSidebar({ onTopicSelect }: CourseSidebarProps = {}) {
  const {
    selectedCourseId,
    setSelectedCourseId,
    selectedTopicId,
    setSelectedTopicId
  } = useAppContext();
  const {
    courses,
    addCourse,
    updateCourse,
    deleteCourse,
    duplicateCourse,
    addTopic,
    updateTopic,
    deleteTopic,
    duplicateTopic,
    moveTopic,
    copyTopic,
    reorderCourses,
    reorderTopics
  } = useCourses();
  const {
    renameTagGlobally,
    duplicateTopicMedia
  } = useMedia();
  const {
    isLicenseValid,
    canEdit,
    canEditContent,
    readOnlyReason,
    canAccessCourse
  } = useLicense();
  const {
    addToast
  } = useToastContext();
  const {
    recordCourseCreate,
    recordCourseUpdate,
    recordCourseDelete,
    recordTopicCreate,
    recordTopicUpdate,
    recordTopicDelete
  } = useHistoryContext();

  // Filter courses based on license permissions
  const accessibleCourses = useMemo(() => {
    return courses.filter(c => canAccessCourse(c.id));
  }, [courses, canAccessCourse]);

  // Creating new courses/topics is scoped to the user's OWN tenant, so the
  // null-owner form of the check is what gates the "+" affordances.
  const hasEditPermission = isLicenseValid && canEditContent(null);
  /**
   * Content-scoped: a course shared from another tenant is read-only, even for
   * an editor. Mirrors `can_write_tenant(auth.uid(), admin_name)`.
   */
  const canEditCourse = useCallback(
    (course?: Course | { admin_name?: string | null } | null) =>
      isLicenseValid && canEditContent((course as any)?.admin_name ?? null),
    [isLicenseValid, canEditContent],
  );
  const courseReadOnlyReason = useCallback(
    (course?: Course | { admin_name?: string | null } | null) =>
      readOnlyReason((course as any)?.admin_name ?? null),
    [readOnlyReason],
  );
  const [expandedCourses, setExpandedCourses] = useState<Set<string>>(new Set());
  const [isAddingCourse, setIsAddingCourse] = useState(false);
  const [newCourseTitle, setNewCourseTitle] = useState('');
  const [addingTopicFor, setAddingTopicFor] = useState<string | null>(null);
  const [newTopicTitle, setNewTopicTitle] = useState('');
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [originalTitle, setOriginalTitle] = useState('');
  const [draggedCourse, setDraggedCourse] = useState<Course | null>(null);
  const [draggedTopic, setDraggedTopic] = useState<{
    topic: Topic;
    courseId: string;
  } | null>(null);

  // Move/Copy dialog state
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [topicToMove, setTopicToMove] = useState<Topic | null>(null);
  const [sourceCourseForMove, setSourceCourseForMove] = useState<Course | null>(null);
  
  // Import course dialog state
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [templatesDialogOpen, setTemplatesDialogOpen] = useState(false);
  const [langCourse, setLangCourse] = useState<Course | null>(null);
  const { saveAsTemplate } = useCourseTemplates({ enabled: false });
  const [pendingDelete, setPendingDelete] = useState<{type: 'course' | 'topic'; id: string; course?: Course; topic?: Topic; courseId?: string} | null>(null);
  const [selectedTopicIds, setSelectedTopicIds] = useState<Set<string>>(new Set());

  const selectedTopics = useMemo(() => {
    const rows: { topic: Topic; courseId: string }[] = [];
    for (const course of accessibleCourses) {
      for (const topic of course.topics || []) {
        if (selectedTopicIds.has(topic.id)) rows.push({ topic, courseId: course.id });
      }
    }
    return rows;
  }, [accessibleCourses, selectedTopicIds]);

  const toggleTopicSelection = (topicId: string) => {
    setSelectedTopicIds(prev => {
      const next = new Set(prev);
      next.has(topicId) ? next.delete(topicId) : next.add(topicId);
      return next;
    });
  };

  const selectAllCourseTopics = (course: Course) => {
    setSelectedTopicIds(prev => {
      const next = new Set(prev);
      const ids = (course.topics || []).map(t => t.id);
      const allSelected = ids.length > 0 && ids.every(id => next.has(id));
      ids.forEach(id => allSelected ? next.delete(id) : next.add(id));
      return next;
    });
  };

  const applyBulkTopicUpdate = async (updates: Partial<Topic>, label: string) => {
    if (!hasEditPermission || selectedTopics.length === 0) return;
    try {
      await Promise.all(selectedTopics.map(({ topic }) => updateTopic(topic.id, updates as any)));
      addToast(`${label} applied to ${selectedTopics.length} topic${selectedTopics.length === 1 ? '' : 's'}`, 'success');
    } catch {
      addToast('Failed to apply bulk topic settings', 'error');
    }
  };

  const applyCoursePodcastMode = async (course: Course, updates: Partial<Topic>, label: string) => {
    const topics = course.topics || [];
    if (!hasEditPermission || topics.length === 0) return;
    try {
      await Promise.all(topics.map(topic => updateTopic(topic.id, updates as any)));
      addToast(`${label} applied to ${topics.length} topic${topics.length === 1 ? '' : 's'}`, 'success');
    } catch {
      addToast('Failed to apply course podcast settings', 'error');
    }
  };

  const toggleExpand = (courseId: string) => {
    const newExpanded = new Set(expandedCourses);
    if (newExpanded.has(courseId)) {
      newExpanded.delete(courseId);
    } else {
      newExpanded.add(courseId);
    }
    setExpandedCourses(newExpanded);
  };
  const handleAddCourse = async () => {
    if (!hasEditPermission) {
      addToast('You need editor permissions to create courses', 'error');
      return;
    }
    if (newCourseTitle.trim()) {
      try {
        const course = await addCourse(newCourseTitle.trim());
        if (course) {
          setSelectedCourseId(course.id);
          recordCourseCreate(course);
          addToast(`Course "${newCourseTitle}" created`, 'success');
        }
        setNewCourseTitle('');
        setIsAddingCourse(false);
      } catch (err) {
        addToast('Failed to create course', 'error');
      }
    }
  };
  const handleAddTopic = async (courseId: string) => {
    if (!hasEditPermission) {
      addToast('You need editor permissions to add topics', 'error');
      return;
    }
    if (newTopicTitle.trim()) {
      try {
        const topic = await addTopic(courseId, newTopicTitle.trim());
        if (topic) {
          setSelectedTopicId(topic.id);
          recordTopicCreate(topic, courseId);
          addToast(`Topic "${newTopicTitle}" added`, 'success');
        }
        setNewTopicTitle('');
        setAddingTopicFor(null);
        setExpandedCourses(prev => new Set([...prev, courseId]));
      } catch (err) {
        addToast('Failed to add topic', 'error');
      }
    }
  };
  const handleDuplicateCourse = async (courseId: string) => {
    try {
      const newCourse = await duplicateCourse(courseId, duplicateTopicMedia);
      if (newCourse) {
        recordCourseCreate(newCourse);
      }
      addToast('Course duplicated with media', 'success');
    } catch (err) {
      addToast('Failed to duplicate course', 'error');
    }
  };
  const handleDuplicateTopic = async (topicId: string) => {
    try {
      const newTopic = await duplicateTopic(topicId, duplicateTopicMedia);
      if (newTopic) {
        recordTopicCreate(newTopic, newTopic.course_id);
      }
      addToast('Topic duplicated with media', 'success');
    } catch (err) {
      addToast('Failed to duplicate topic', 'error');
    }
  };
  const handleRenameCourse = async (courseId: string) => {
    const course = courses.find(c => c.id === courseId);
    if (editingTitle.trim() && course) {
      try {
        const beforeCourse = {
          ...course
        };
        await updateCourse(courseId, {
          title: editingTitle.trim()
        });
        recordCourseUpdate(beforeCourse, {
          ...course,
          title: editingTitle.trim()
        });
        addToast('Course renamed', 'success');
      } catch (err) {
        addToast('Failed to rename course', 'error');
      }
    }
    setEditingCourseId(null);
    setEditingTitle('');
  };
  const handleRenameTopic = async (topicId: string) => {
    // Find the topic
    let topic: Topic | undefined;
    let courseId: string | undefined;
    for (const c of courses) {
      const found = c.topics?.find(t => t.id === topicId);
      if (found) {
        topic = found;
        courseId = c.id;
        break;
      }
    }
    if (editingTitle.trim() && topic && courseId) {
      try {
        const beforeTopic = {
          ...topic
        };
        await updateTopic(topicId, {
          title: editingTitle.trim()
        });
        recordTopicUpdate(beforeTopic, {
          ...topic,
          title: editingTitle.trim()
        });

        // Also update the corresponding tag in media library
        if (originalTitle && editingTitle.trim().toLowerCase() !== originalTitle.toLowerCase()) {
          try {
            await renameTagGlobally(originalTitle.toLowerCase().trim(), editingTitle.trim().toLowerCase());
            addToast('Topic renamed and tags updated', 'success');
          } catch {
            // Tag rename might fail if no media has that tag
            addToast('Topic renamed', 'success');
          }
        } else {
          addToast('Topic renamed', 'success');
        }
      } catch (err) {
        addToast('Failed to rename topic', 'error');
      }
    }
    setEditingTopicId(null);
    setEditingTitle('');
    setOriginalTitle('');
  };
  const handleMoveTopic = async (topicId: string, targetCourseId: string) => {
    try {
      await moveTopic(topicId, targetCourseId);
      addToast('Topic moved', 'success');
      // Update selection if needed
      if (selectedTopicId === topicId) {
        setSelectedCourseId(targetCourseId);
      }
      setExpandedCourses(prev => new Set([...prev, targetCourseId]));
    } catch (err) {
      addToast('Failed to move topic', 'error');
    }
  };
  const handleCopyTopic = async (topicId: string, targetCourseId: string) => {
    try {
      await copyTopic(topicId, targetCourseId, duplicateTopicMedia);
      addToast('Topic copied with media', 'success');
      setExpandedCourses(prev => new Set([...prev, targetCourseId]));
    } catch (err) {
      addToast('Failed to copy topic', 'error');
    }
  };
  const openMoveDialog = (topic: Topic, course: Course) => {
    setTopicToMove(topic);
    setSourceCourseForMove(course);
    setMoveDialogOpen(true);
  };
  const handleCourseDragStart = (course: Course) => {
    if (!canEditCourse(course)) return;
    setDraggedCourse(course);
  };
  /** A refused reorder must reach the user, not become an unhandled rejection. */
  const reportReorderFailure = (err: unknown, what: string) => {
    addToast(
      isWriteRejected(err)
        ? `${what} order not saved — the database refused it (no permission, or an item no longer exists)`
        : err instanceof Error && err.message.includes('only partly saved')
        ? err.message
        : `${what} order not saved — check your connection and try again`,
      'error',
    );
  };
  const handleCourseDrop = async (targetCourse: Course) => {
    if (!canEditCourse(targetCourse) || !canEditCourse(draggedCourse)) return;
    if (!draggedCourse || draggedCourse.id === targetCourse.id) return;
    const newOrder = courses.filter(c => c.id !== draggedCourse.id);
    const targetIndex = newOrder.findIndex(c => c.id === targetCourse.id);
    newOrder.splice(targetIndex, 0, draggedCourse);
    setDraggedCourse(null);
    try {
      await reorderCourses(newOrder);
    } catch (err) {
      reportReorderFailure(err, 'Course');
    }
  };
  const handleTopicDragStart = (topic: Topic, courseId: string) => {
    if (!canEditCourse(courses.find(c => c.id === courseId))) return;
    setDraggedTopic({
      topic,
      courseId
    });
  };
  const handleTopicDrop = async (targetTopic: Topic, courseId: string) => {
    if (!canEditCourse(courses.find(c => c.id === courseId))) return;
    if (!draggedTopic || draggedTopic.topic.id === targetTopic.id) return;
    if (draggedTopic.courseId !== courseId) return; // Only reorder within same course

    const course = courses.find(c => c.id === courseId);
    if (!course?.topics) return;
    const newOrder = course.topics.filter(t => t.id !== draggedTopic.topic.id);
    const targetIndex = newOrder.findIndex(t => t.id === targetTopic.id);
    newOrder.splice(targetIndex, 0, draggedTopic.topic);
    setDraggedTopic(null);
    try {
      await reorderTopics(courseId, newOrder);
    } catch (err) {
      reportReorderFailure(err, 'Topic');
    }
  };
  const expandAll = () => {
    setExpandedCourses(new Set(accessibleCourses.map(c => c.id)));
  };
  const collapseAll = () => {
    setExpandedCourses(new Set());
  };
  const allExpanded = accessibleCourses.length > 0 && expandedCourses.size === accessibleCourses.length;

  // Handle course import from PDF/Word
  const handleImportCourse = async (courseName: string, topics: { title: string; content: string; tags: string[] }[]) => {
    try {
      const course = await addCourse(courseName);
      if (course) {
        setSelectedCourseId(course.id);
        recordCourseCreate(course);
        
        // Add all topics
        for (const topicData of topics) {
          const topic = await addTopic(course.id, topicData.title);
          if (topic) {
            await updateTopic(topic.id, { content: topicData.content });
            recordTopicCreate(topic, course.id);
          }
        }
        
        setExpandedCourses(prev => new Set([...prev, course.id]));
        addToast(`Course "${courseName}" imported with ${topics.length} topics`, 'success');
      }
    } catch (err) {
      addToast('Failed to import course', 'error');
      throw err;
    }
  };

  return <aside className="w-72 h-full glass-panel border-r flex flex-col border-slate-500">
      <div className="p-4 border-b border-border/50">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold text-sm text-muted-foreground uppercase tracking-wide">Courses</h2>
          <div className="flex items-center gap-1">
            {accessibleCourses.length > 0 && <button onClick={allExpanded ? collapseAll : expandAll} className="p-1.5 rounded-md hover:bg-muted transition-colors text-muted-foreground" title={allExpanded ? "Collapse All" : "Expand All"}>
                {allExpanded ? <ChevronsDownUp className="h-4 w-4" /> : <ChevronsUpDown className="h-4 w-4" />}
              </button>}
            {hasEditPermission && (
              <>
                <button 
                  onClick={() => setImportDialogOpen(true)} 
                  className="p-1.5 rounded-md hover:bg-muted transition-colors text-muted-foreground"
                  title="Import from PDF/Word"
                >
                  <FileUp className="h-4 w-4" />
                </button>
                <button 
                  onClick={() => setTemplatesDialogOpen(true)} 
                  className="p-1.5 rounded-md hover:bg-muted transition-colors text-muted-foreground"
                  title="Course Templates"
                >
                  <LayoutTemplate className="h-4 w-4" />
                </button>
                <button onClick={() => setIsAddingCourse(true)} className="p-1.5 rounded-md hover:bg-muted transition-colors text-primary" title="Create Course">
                  <Plus className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        </div>
        
        {isAddingCourse && <div className="flex gap-2">
            <input type="text" value={newCourseTitle} onChange={e => setNewCourseTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleAddCourse()} placeholder="Course name..." className="flex-1 px-3 py-2 text-sm rounded-md bg-muted border border-border/50 focus:outline-none focus:ring-2 focus:ring-primary/50" autoFocus maxLength={100} />
            <button onClick={handleAddCourse} className="px-3 py-2 rounded-md bg-primary text-primary-foreground text-sm">
              Add
            </button>
          </div>}
      </div>
      
      {/* Import Course Dialog */}
      <ImportCourseDialog
        open={importDialogOpen}
        onOpenChange={setImportDialogOpen}
        onImport={handleImportCourse}
      />
      <CourseTemplatesDialog
        open={templatesDialogOpen}
        onOpenChange={setTemplatesDialogOpen}
      />

      {hasEditPermission && selectedTopics.length > 0 && (
        <div className="border-b border-border/50 bg-primary/5 p-2 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">{selectedTopics.length} selected</span>
            <button onClick={() => setSelectedTopicIds(new Set())} className="text-muted-foreground hover:text-foreground">Clear</button>
          </div>
          <div className="grid grid-cols-2 gap-1">
            <button onClick={() => applyBulkTopicUpdate({ podcast_mode: true, podcast_regular_enabled: true, podcast_canvas_enabled: false } as any, 'Regular podcast')} className="rounded bg-muted px-2 py-1.5 hover:bg-muted/80">Regular</button>
            <button onClick={() => applyBulkTopicUpdate({ podcast_mode: true, podcast_regular_enabled: false, podcast_canvas_enabled: true } as any, 'Canvas podcast')} className="rounded bg-muted px-2 py-1.5 hover:bg-muted/80">Canvas</button>
            <button onClick={() => applyBulkTopicUpdate({ podcast_mode: true, podcast_regular_enabled: true, podcast_canvas_enabled: true } as any, 'Regular + Canvas podcast')} className="rounded bg-muted px-2 py-1.5 hover:bg-muted/80">Both</button>
            <button onClick={() => applyBulkTopicUpdate({ podcast_mode: false, podcast_regular_enabled: false, podcast_canvas_enabled: false } as any, 'Podcast off')} className="rounded bg-muted px-2 py-1.5 hover:bg-muted/80">Off</button>
            <button onClick={() => applyBulkTopicUpdate({ status: 'published' } as any, 'Published')} className="rounded bg-muted px-2 py-1.5 hover:bg-muted/80">Publish</button>
            <button onClick={() => applyBulkTopicUpdate({ status: 'draft' } as any, 'Draft')} className="rounded bg-muted px-2 py-1.5 hover:bg-muted/80">Draft</button>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto scrollbar-thin p-2">
        {accessibleCourses.length === 0 ? <div className="text-center text-muted-foreground text-sm py-8 px-4">
            <BookOpen className="h-8 w-8 mx-auto mb-3 opacity-50" />
            <p>No courses available</p>
            {hasEditPermission ? <p className="text-xs mt-1">Click + to create your first course</p> : <p className="text-xs mt-1">Contact administrator for access</p>}
          </div> : <div className="space-y-1">
            {accessibleCourses.map(course => <div key={course.id} draggable={canEditCourse(course)} onDragStart={() => handleCourseDragStart(course)} onDragOver={e => e.preventDefault()} onDrop={() => handleCourseDrop(course)} onDragEnd={() => setDraggedCourse(null)}>
                <div className={cn('tree-item group', selectedCourseId === course.id && !selectedTopicId && 'active', draggedCourse?.id === course.id && 'opacity-50')}>
                  {canEditCourse(course) && <GripVertical className="h-3 w-3 text-muted-foreground opacity-0 group-hover:opacity-100 cursor-grab" />}
                  <button onClick={() => toggleExpand(course.id)} className="p-0.5 hover:bg-muted/50 rounded">
                    {expandedCourses.has(course.id) ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  </button>
                  <BookOpen className="h-4 w-4 text-primary" />
                  
                  {editingCourseId === course.id ? <div className="flex-1 flex gap-1">
                      <input type="text" value={editingTitle} onChange={e => setEditingTitle(e.target.value)} onKeyDown={e => {
                if (e.key === 'Enter') handleRenameCourse(course.id);
                if (e.key === 'Escape') setEditingCourseId(null);
              }} className="flex-1 px-1 py-0.5 text-sm bg-muted rounded border border-border focus:outline-none" autoFocus maxLength={100} />
                      <button onClick={() => handleRenameCourse(course.id)} className="p-0.5">
                        <Check className="h-3 w-3 text-success" />
                      </button>
                      <button onClick={() => setEditingCourseId(null)} className="p-0.5">
                        <X className="h-3 w-3 text-destructive" />
                      </button>
                    </div> : <span className="flex-1 truncate cursor-pointer" title={course.title} onClick={() => {
              setSelectedCourseId(course.id);
              setSelectedTopicId(null);
            }}>
                      {course.title}
                    </span>}
                  {courseReadOnlyReason(course) && (
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border/50 flex-shrink-0"
                      title={courseReadOnlyReason(course) ?? undefined}
                      data-testid="read-only-reason"
                    >
                      Read-only
                    </span>
                  )}

                  {canEditCourse(course) && !editingCourseId && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button onClick={e => e.stopPropagation()} className="opacity-0 group-hover:opacity-100 p-1 hover:bg-muted rounded transition-opacity flex-shrink-0" title="Actions">
                          <MoreVertical className="h-4 w-4" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuItem onClick={() => { setEditingCourseId(course.id); setEditingTitle(course.title); }}>
                          <Edit2 className="h-4 w-4 mr-2" /> Rename
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleDuplicateCourse(course.id)}>
                          <Copy className="h-4 w-4 mr-2" /> Duplicate
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => { setAddingTopicFor(course.id); setExpandedCourses(prev => new Set([...prev, course.id])); }}>
                          <Plus className="h-4 w-4 mr-2" /> Add Topic
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => selectAllCourseTopics(course)}>
                          <Check className="h-4 w-4 mr-2" /> Select all topics
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => applyCoursePodcastMode(course, { podcast_mode: true, podcast_regular_enabled: true, podcast_canvas_enabled: false } as any, 'Regular podcast')}>
                          Regular podcast for all
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => applyCoursePodcastMode(course, { podcast_mode: true, podcast_regular_enabled: false, podcast_canvas_enabled: true } as any, 'Canvas podcast')}>
                          Canvas podcast for all
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => applyCoursePodcastMode(course, { podcast_mode: true, podcast_regular_enabled: true, podcast_canvas_enabled: true } as any, 'Regular + Canvas podcast')}>
                          Regular + Canvas for all
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => applyCoursePodcastMode(course, { podcast_mode: false, podcast_regular_enabled: false, podcast_canvas_enabled: false } as any, 'Podcast off')}>
                          Podcast off for all
                        </DropdownMenuItem>
                         <DropdownMenuItem onClick={() => setLangCourse(course)}>
                           <Languages className="h-4 w-4 mr-2" /> Prepare languages
                         </DropdownMenuItem>
                         <DropdownMenuItem onClick={() => { const name = prompt('Template name:', course.title); if (name) { saveAsTemplate(course.id, name).then(() => addToast('Saved as template', 'success')).catch(() => addToast('Failed to save template', 'error')); } }}>
                          <Save className="h-4 w-4 mr-2" /> Save as Template
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => { navigator.clipboard.writeText(course.id); addToast('Course ID copied', 'success'); }}>
                          <Clipboard className="h-4 w-4 mr-2" /> Copy ID
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => setPendingDelete({ type: 'course', id: course.id, course })} className="text-destructive focus:text-destructive">
                          <Trash2 className="h-4 w-4 mr-2" /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>

                {expandedCourses.has(course.id) && <div className="ml-6 mt-1 space-y-1">
                    {addingTopicFor === course.id && <div className="flex gap-2 px-2 py-1">
                        <input type="text" value={newTopicTitle} onChange={e => setNewTopicTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleAddTopic(course.id)} onBlur={() => setAddingTopicFor(null)} placeholder="Topic name..." className="flex-1 px-2 py-1 text-sm rounded bg-muted border border-border/50 focus:outline-none focus:ring-2 focus:ring-primary/50" autoFocus maxLength={100} />
                      </div>}
                    {course.topics?.map(topic => <div key={topic.id} draggable={canEditCourse(course)} onDragStart={e => {
              e.stopPropagation();
              handleTopicDragStart(topic, course.id);
            }} onDragOver={e => e.preventDefault()} onDrop={e => {
              e.stopPropagation();
              handleTopicDrop(topic, course.id);
            }} onDragEnd={() => setDraggedTopic(null)} className={cn('tree-item group pl-4', selectedTopicId === topic.id && 'active', draggedTopic?.topic.id === topic.id && 'opacity-50')} onClick={() => {
              setSelectedCourseId(course.id);
              setSelectedTopicId(topic.id);
              onTopicSelect?.();
            }}>
                        {canEditCourse(course) && <input type="checkbox" checked={selectedTopicIds.has(topic.id)} onChange={(e) => { e.stopPropagation(); toggleTopicSelection(topic.id); }} onClick={(e) => e.stopPropagation()} className="h-3.5 w-3.5 accent-primary flex-shrink-0" aria-label={`Select ${topic.title}`} />}
                        {canEditCourse(course) && <GripVertical className="h-3 w-3 text-muted-foreground opacity-0 group-hover:opacity-100 cursor-grab" />}
                        <FileText className="h-4 w-4" />
                        
                        {editingTopicId === topic.id ? <div className="flex-1 flex gap-1">
                            <input type="text" value={editingTitle} onChange={e => setEditingTitle(e.target.value)} onKeyDown={e => {
                  if (e.key === 'Enter') handleRenameTopic(topic.id);
                  if (e.key === 'Escape') setEditingTopicId(null);
                }} onClick={e => e.stopPropagation()} className="flex-1 px-1 py-0.5 text-sm bg-muted rounded border border-border focus:outline-none" autoFocus maxLength={100} />
                            <button onClick={e => {
                  e.stopPropagation();
                  handleRenameTopic(topic.id);
                }} className="p-0.5">
                              <Check className="h-3 w-3 text-success" />
                            </button>
                          </div> : <>
                            {(topic as any).status === 'draft' && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-muted text-muted-foreground border border-border/50 flex-shrink-0">Draft</span>
                            )}
                            <span className="flex-1 text-sm leading-snug break-words whitespace-normal line-clamp-2" title={topic.title}>{topic.title}</span>
                          </>}

                        {canEditCourse(course) && !editingTopicId && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button onClick={e => e.stopPropagation()} className="opacity-0 group-hover:opacity-100 p-1 hover:bg-muted rounded transition-opacity flex-shrink-0" title="Actions">
                                <MoreVertical className="h-4 w-4" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-48">
                              <DropdownMenuItem onClick={() => { setEditingTopicId(topic.id); setEditingTitle(topic.title); setOriginalTitle(topic.title); }}>
                                <Edit2 className="h-4 w-4 mr-2" /> Rename
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => handleDuplicateTopic(topic.id)}>
                                <Copy className="h-4 w-4 mr-2" /> Duplicate
                              </DropdownMenuItem>
                              {accessibleCourses.length > 1 && (
                                <DropdownMenuItem onClick={() => openMoveDialog(topic, course)}>
                                  <ArrowRight className="h-4 w-4 mr-2" /> Move / Copy
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem onClick={() => { const newStatus = (topic as any).status === 'draft' ? 'published' : 'draft'; updateTopic(topic.id, { status: newStatus } as any); addToast(`Topic ${newStatus === 'draft' ? 'set to draft' : 'published'}`, 'info'); }}>
                                {(topic as any).status === 'draft' ? <Eye className="h-4 w-4 mr-2" /> : <EyeOff className="h-4 w-4 mr-2" />}
                                {(topic as any).status === 'draft' ? 'Publish' : 'Set as Draft'}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => { navigator.clipboard.writeText(topic.id); addToast('Topic ID copied', 'success'); }}>
                                <Clipboard className="h-4 w-4 mr-2" /> Copy ID
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onClick={() => setPendingDelete({ type: 'topic', id: topic.id, topic, courseId: course.id })} className="text-destructive focus:text-destructive">
                                <Trash2 className="h-4 w-4 mr-2" /> Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>)}
                    {(!course.topics || course.topics.length === 0) && addingTopicFor !== course.id && <p className="text-xs text-muted-foreground px-4 py-2">No topics</p>}
                  </div>}
              </div>)}
          </div>}
      </div>

      {/* Move/Copy Topic Dialog */}
      <MoveTopicDialog open={moveDialogOpen} onOpenChange={setMoveDialogOpen} topic={topicToMove} sourceCourse={sourceCourseForMove} courses={courses} onMove={handleMoveTopic} onCopy={handleCopyTopic} />
      {langCourse && (
        <CourseLanguagesDialog
          open={!!langCourse}
          onOpenChange={(o) => { if (!o) setLangCourse(null); }}
          courseTitle={langCourse.title}
          topics={langCourse.topics ?? []}
          onOpenTopic={(tid) => {
            setSelectedCourseId(langCourse.id);
            setSelectedTopicId(tid);
            onTopicSelect?.();
          }}
        />
      )}
      <ConfirmDialog
        open={!!pendingDelete}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        description={pendingDelete?.type === 'course' ? 'Delete this course?' : 'Delete this topic?'}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={() => {
          if (!pendingDelete) return;
          if (pendingDelete.type === 'course') {
            if (pendingDelete.course) recordCourseDelete(pendingDelete.course);
            deleteCourse(pendingDelete.id);
            if (selectedCourseId === pendingDelete.id) { setSelectedCourseId(null); setSelectedTopicId(null); }
            addToast('Course deleted', 'info');
          } else {
            if (pendingDelete.topic && pendingDelete.courseId) recordTopicDelete(pendingDelete.topic, pendingDelete.courseId);
            deleteTopic(pendingDelete.id);
            if (selectedTopicId === pendingDelete.id) setSelectedTopicId(null);
            addToast('Topic deleted', 'info');
          }
          setPendingDelete(null);
        }}
      />
    </aside>;
}