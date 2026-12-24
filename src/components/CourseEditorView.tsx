import { useState, useEffect } from 'react';
import { useAppContext } from '@/contexts/AppContext';
import { useCourses } from '@/hooks/useCourses';
import { useLicense } from '@/contexts/LicenseContext';
import { CourseSidebar } from './CourseSidebar';
import { TopicEditor } from './TopicEditor';
import { KnowledgeBasePanel } from './KnowledgeBasePanel';
import { CanvasEditor } from './canvas/CanvasEditor';
import { TopicQuickJump } from './editor/TopicQuickJump';
import { SlideFormatPicker } from './course/SlideFormatPicker';
import { CinematicPresenter } from './canvas/CinematicPresenter';
import { BookOpen, Plus, Brain, List, LayoutGrid, Sparkles, MonitorPlay } from 'lucide-react';
import { useToastContext } from '@/hooks/useToast.tsx';
import { useHistoryContext } from '@/contexts/HistoryContext';
import { useCompactLayout, useIsMobile } from '@/hooks/use-mobile';
import { EmptyState } from '@/components/ui/page-shell';
import {
  Sheet,
  SheetContent,
  SheetTitle,
} from '@/components/ui/sheet';
import { shouldIgnoreShortcut } from '@/lib/keyboard';

export function CourseEditorView() {
  const { selectedCourseId, selectedTopicId, setSelectedCourseId, setSelectedTopicId, setCurrentView } = useAppContext();
  const { courses, addCourse, updateCourse } = useCourses();
  const { isLicenseValid, canEditContent, canPresent } = useLicense();
  const { addToast } = useToastContext();
  const { recordCourseCreate } = useHistoryContext();
  const canCreateCourses = isLicenseValid && canEditContent(null);
  const [showKB, setShowKB] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'list' | 'canvas'>('list');
  const [cinematicOpen, setCinematicOpen] = useState(false);
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const compactNavigation = useCompactLayout();
  const isMobile = useIsMobile();

  const selectedCourse = courses.find(c => c.id === selectedCourseId);

  // Ctrl/Cmd+K — quick jump between topics of the current course.
  // Only active while the editor view is mounted, so Presenter/Podcast
  // hotkeys are untouched.
  useEffect(() => {
    if (!selectedCourseId || cinematicOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (shouldIgnoreShortcut(e)) return;
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setQuickJumpOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedCourseId, cinematicOpen]);


  const handleCreateCourse = async () => {
    if (!canCreateCourses) {
      addToast('You need editor permissions to create courses', 'error');
      return;
    }
    try {
      const course = await addCourse('My First Course');
      if (course) {
        setSelectedCourseId(course.id);
        recordCourseCreate(course);
        addToast('Course created!', 'success');
      }
    } catch (err) {
      addToast('Failed to create course', 'error');
    }
  };

  return (
    <div className="flex h-full">
      {/* Desktop sidebar */}
      {!compactNavigation && <CourseSidebar />}

      {/* Mobile sidebar sheet */}
      {compactNavigation && (
        <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
          <SheetContent side="left" className="w-[300px] p-0">
            <SheetTitle className="sr-only">Courses</SheetTitle>
            <CourseSidebar onTopicSelect={() => setMobileSidebarOpen(false)} />
          </SheetContent>
        </Sheet>
      )}
      
      <main className="flex-1 min-w-0 flex flex-col overflow-hidden relative">
        {/* Mobile floating buttons */}
        {compactNavigation && (
          <button
            onClick={() => setMobileSidebarOpen(true)}
            className="absolute top-4 left-4 z-20 inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-muted hover:bg-muted/80 border border-border/50 text-sm transition-colors shadow-sm min-h-[44px]"
            title="Courses"
          >
            <List className="h-4 w-4 text-primary" />
            <span>Courses</span>
          </button>
        )}

        {/* Knowledge Base floating button */}
        {selectedCourseId && canCreateCourses && (
          <button
            onClick={() => setShowKB(true)}
            className="fixed bottom-4 right-4 z-30 inline-flex items-center gap-2 px-3 py-2 rounded-full bg-primary/90 hover:bg-primary text-primary-foreground border border-primary/40 text-sm shadow-lg min-h-[44px]"
            title="Knowledge Base"
          >
            <Brain className="h-4 w-4" />
            <span className="hidden sm:inline">Knowledge Base</span>
          </button>
        )}

        {/* List/Canvas mode switcher — only visible when a course is picked and no topic is open.
            On mobile the top-left/right chips already occupy the corners, so we drop the switcher
            down a row to avoid covering them. */}
        {selectedCourse && !selectedTopicId && (
          <div className={`absolute left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 p-1 rounded-lg bg-background/90 backdrop-blur border border-border/60 shadow-sm ${compactNavigation ? 'top-16' : 'top-4'}`}>
            <button
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded text-sm transition-colors ${
                viewMode === 'list' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
              }`}
            >
              <List className="h-4 w-4" /> List
            </button>
            <button
              onClick={() => setViewMode('canvas')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded text-sm transition-colors ${
                viewMode === 'canvas' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
              }`}
              title="Prezi-style spatial canvas"
            >
              <LayoutGrid className="h-4 w-4" /> Canvas
              <Sparkles className="h-3 w-3 text-amber-500" />
            </button>
          </div>
        )}

        {selectedTopicId && selectedCourseId ? (
          <TopicEditor courseId={selectedCourseId} topicId={selectedTopicId} />
        ) : selectedCourse && viewMode === 'canvas' && isMobile ? (
          /* Phones: slide layout needs precision a finger can't give on a small
             screen. Everything else in the course stays editable here, and the
             canvas presentation can still be watched. */
          <div className="flex-1 flex items-center justify-center overflow-y-auto p-6">
            <div className="text-center w-full max-w-sm space-y-4">
              <LayoutGrid className="h-12 w-12 mx-auto text-primary/50" />
              <h2 className="text-lg font-semibold">Slide layout needs a larger screen</h2>
              <p className="text-sm text-muted-foreground">
                Arranging slides on the canvas works on a tablet or computer. You can still
                edit topics, text and pictures from this phone.
              </p>
              <div className="flex flex-col gap-2">
                <button
                  onClick={() => setViewMode('list')}
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-primary text-primary-foreground font-medium min-h-[44px]"
                >
                  <List className="h-4 w-4" /> Back to topics
                </button>
                <button
                  onClick={() => setCinematicOpen(true)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg border border-border min-h-[44px]"
                >
                  <Sparkles className="h-4 w-4" /> Watch canvas presentation
                </button>
              </div>
            </div>
          </div>
        ) : selectedCourse && viewMode === 'canvas' ? (
          <CanvasEditor course={selectedCourse} onPresent={() => setCinematicOpen(true)} />

        ) : selectedCourse ? (
          <div className="flex-1 flex items-center justify-center overflow-y-auto p-4">
            <div className="text-center w-full max-w-xl">
              <BookOpen className="h-16 w-16 mx-auto mb-4 text-primary/50" />
              <h2 className="text-xl font-semibold mb-2">{selectedCourse.title}</h2>
              <p className="text-muted-foreground mb-4">
                {selectedCourse.topics?.length || 0} topic{(selectedCourse.topics?.length || 0) !== 1 ? 's' : ''}
              </p>
              <p className="text-sm text-muted-foreground mb-4">
                {compactNavigation ? 'Tap "Courses" to select a topic' : 'Select a topic from the sidebar to start editing'}
              </p>
              {canPresent && (
                <button
                  onClick={() => setCurrentView('presenter')}
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 mb-4 rounded-lg bg-primary text-primary-foreground min-h-[44px]"
                >
                  <MonitorPlay className="h-4 w-4" /> Present slides
                </button>
              )}
              <SlideFormatPicker
                value={selectedCourse.slide_format}
                topicCount={selectedCourse.topics?.length || 0}
                disabled={!canCreateCourses}
                onChange={async (format) => {
                  try {
                    await updateCourse(selectedCourse.id, { slide_format: format });
                    addToast('Slide format updated', 'success');
                  } catch {
                    addToast('Failed to update slide format', 'error');
                  }
                }}
              />
            </div>
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center">
            <EmptyState
              icon={BookOpen}
              title="Welcome to inKD"
              description="Create and organize your courses with ease. Start by creating your first course."
              className="max-w-md"
              action={canCreateCourses ? (
                <button
                  onClick={handleCreateCourse}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground font-medium transition-colors min-h-[44px]"
                >
                  <Plus className="h-5 w-5" />
                  Create Your First Course
                </button>
              ) : (
                <p className="text-sm text-muted-foreground">
                  You need editor permissions to create courses
                </p>
              )}
            />
          </div>
        )}
      </main>

      {/* Knowledge Base Panel */}
      {selectedCourseId && (
        <KnowledgeBasePanel
          courseId={selectedCourseId}
          open={showKB}
          onClose={() => setShowKB(false)}
        />
      )}

      {/* Cinematic (Prezi-style) presenter */}
      {cinematicOpen && selectedCourse && (
        <CinematicPresenter
          course={selectedCourse}
          onExit={() => setCinematicOpen(false)}
          onSwitchToRegular={() => setCinematicOpen(false)}
        />
      )}

      {/* Ctrl/Cmd+K topic quick jump */}
      {selectedCourse && (
        <TopicQuickJump
          open={quickJumpOpen}
          onOpenChange={setQuickJumpOpen}
          topics={(selectedCourse.topics || []).map((t) => ({ id: t.id, title: t.title, content: t.content }))}
          onSelect={(id) => setSelectedTopicId(id)}
        />
      )}

    </div>
  );
}
