import { useState } from 'react';
import { useCourseTemplates, CourseTemplate } from '@/hooks/useCourseTemplates';
import { useToastContext } from '@/hooks/useToast.tsx';
import { useAppContext } from '@/contexts/AppContext';
import { useHistoryContext } from '@/contexts/HistoryContext';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { BookOpen, Trash2, Plus, Loader2, FileText } from 'lucide-react';

interface CourseTemplatesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CourseTemplatesDialog({ open, onOpenChange }: CourseTemplatesDialogProps) {
  const { templates, loading, error, fetchTemplates, createFromTemplate, deleteTemplate } = useCourseTemplates({ enabled: open });
  const { addToast } = useToastContext();
  const { setSelectedCourseId } = useAppContext();
  const { recordCourseCreate } = useHistoryContext();
  const [creating, setCreating] = useState<string | null>(null);

  const handleUseTemplate = async (template: CourseTemplate) => {
    setCreating(template.id);
    try {
      const course = await createFromTemplate(template.id);
      if (course) {
        setSelectedCourseId(course.id);
        recordCourseCreate(course);
        addToast(`Course "${course.title}" created from template`, 'success');
        onOpenChange(false);
      }
    } catch (err) {
      addToast('Failed to create course from template', 'error');
    } finally {
      setCreating(null);
    }
  };

  const handleDelete = async (templateId: string) => {
    try {
      await deleteTemplate(templateId);
      addToast('Template deleted', 'info');
    } catch (err) {
      addToast('Failed to delete template', 'error');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[92dvh] sm:max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-primary" />
            Course Templates
          </DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        ) : error ? (
          <div className="text-center py-8 text-muted-foreground space-y-3">
            <p className="text-sm">Could not load templates right now.</p>
            <button
              type="button"
              onClick={() => fetchTemplates()}
              className="px-3.5 py-1.5 squircle-sm tap-press bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90"
            >
              Try again
            </button>
          </div>
        ) : templates.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <BookOpen className="h-12 w-12 mx-auto mb-3 opacity-50" />
            <p className="text-sm">No templates yet</p>
            <p className="text-xs mt-1">Save a course as template from the sidebar</p>
          </div>
        ) : (
          <div className="space-y-3">
            {templates.map((template) => {
              const topicCount = template.template_data?.topics?.length || 0;
              return (
                <div key={template.id} className="p-3 rounded-lg border border-border/50 bg-muted/30 hover:bg-muted/50 transition-colors">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <h4 className="font-medium text-sm truncate">{template.name}</h4>
                      <p className="text-xs text-muted-foreground mt-0.5">{template.description}</p>
                      <div className="flex items-center gap-2 mt-2">
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <FileText className="h-3 w-3" />
                          {topicCount} topic{topicCount !== 1 ? 's' : ''}
                        </span>
                        {template.created_by && (
                          <span className="text-xs text-muted-foreground">by {template.created_by}</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button
                        onClick={() => handleUseTemplate(template)}
                        disabled={!!creating}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-medium transition-colors disabled:opacity-50 min-h-[36px]"
                      >
                        {creating === template.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
                        Use
                      </button>
                      <button
                        onClick={() => handleDelete(template.id)}
                        className="p-1.5 rounded-md hover:bg-destructive/20 hover:text-destructive transition-colors min-h-[36px] min-w-[36px] flex items-center justify-center"
                        title="Delete template"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
