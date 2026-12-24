import { useState } from 'react';
import { ArrowRight, Copy, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Course, Topic } from '@/hooks/useCourses';
import { cn } from '@/lib/utils';

interface MoveTopicDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  topic: Topic | null;
  sourceCourse: Course | null;
  courses: Course[];
  onMove: (topicId: string, targetCourseId: string) => void;
  onCopy: (topicId: string, targetCourseId: string) => void;
}

export function MoveTopicDialog({
  open,
  onOpenChange,
  topic,
  sourceCourse,
  courses,
  onMove,
  onCopy,
}: MoveTopicDialogProps) {
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [action, setAction] = useState<'move' | 'copy'>('move');

  const handleConfirm = () => {
    if (!topic || !selectedCourseId) return;
    
    if (action === 'move') {
      onMove(topic.id, selectedCourseId);
    } else {
      onCopy(topic.id, selectedCourseId);
    }
    
    setSelectedCourseId(null);
    onOpenChange(false);
  };

  const availableCourses = courses.filter(c => c.id !== sourceCourse?.id);

  if (!topic) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {action === 'move' ? <ArrowRight className="h-5 w-5 text-primary" /> : <Copy className="h-5 w-5 text-primary" />}
            {action === 'move' ? 'Move' : 'Copy'} Topic
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Topic info */}
          <div className="p-3 bg-muted/50 rounded-lg">
            <p className="text-sm font-medium">{topic.title}</p>
            <p className="text-xs text-muted-foreground">from {sourceCourse?.title}</p>
          </div>

          {/* Action selection */}
          <div className="flex gap-2">
            <button
              onClick={() => setAction('move')}
              className={cn(
                'flex-1 py-2 px-3 rounded-lg text-sm font-medium transition-all',
                action === 'move'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted hover:bg-muted/80'
              )}
            >
              <ArrowRight className="h-4 w-4 inline mr-1" />
              Move
            </button>
            <button
              onClick={() => setAction('copy')}
              className={cn(
                'flex-1 py-2 px-3 rounded-lg text-sm font-medium transition-all',
                action === 'copy'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted hover:bg-muted/80'
              )}
            >
              <Copy className="h-4 w-4 inline mr-1" />
              Copy
            </button>
          </div>

          {/* Target course selection */}
          <div>
            <label className="text-sm font-medium mb-2 block">Select Target Course</label>
            {availableCourses.length === 0 ? (
              <p className="text-sm text-muted-foreground p-3 bg-muted/30 rounded-lg">
                No other courses available. Create another course first.
              </p>
            ) : (
              <div className="space-y-1 max-h-48 overflow-y-auto">
                {availableCourses.map((course) => (
                  <button
                    key={course.id}
                    onClick={() => setSelectedCourseId(course.id)}
                    className={cn(
                      'w-full text-left px-3 py-2 rounded-lg text-sm transition-all',
                      selectedCourseId === course.id
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted hover:bg-muted/80'
                    )}
                  >
                    {course.title}
                    <span className="text-xs opacity-70 ml-2">
                      ({course.topics?.length || 0} topics)
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <DialogFooter>
          <button
            onClick={() => onOpenChange(false)}
            className="px-4 py-2 text-sm rounded-lg hover:bg-muted transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            disabled={!selectedCourseId}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm disabled:opacity-50"
          >
            {action === 'move' ? <ArrowRight className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {action === 'move' ? 'Move' : 'Copy'} Topic
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
