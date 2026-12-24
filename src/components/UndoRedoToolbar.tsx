import { Undo2, Redo2 } from 'lucide-react';
import { HistoryContext } from '@/contexts/HistoryContext';
import { cn } from '@/lib/utils';
import { useContext } from 'react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';

export function UndoRedoToolbar() {
  // Safely check if we're inside HistoryProvider
  const context = useContext(HistoryContext);
  
  // If not in provider, don't render (prevents error during license gate)
  if (!context) {
    return null;
  }
  
  const { canUndo, canRedo, undo, redo, undoLabel, redoLabel } = context;

  return (
    <TooltipProvider>
      <div className="flex items-center gap-1 px-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={undo}
              disabled={!canUndo}
              className={cn(
                'p-1.5 rounded-lg transition-colors',
                canUndo 
                  ? 'hover:bg-muted text-foreground' 
                  : 'text-muted-foreground/40 cursor-not-allowed'
              )}
              aria-label="Undo"
            >
              <Undo2 className="h-4 w-4" />
            </button>
          </TooltipTrigger>
          {undoLabel && (
            <TooltipContent side="bottom">
              <p>Undo: {undoLabel}</p>
            </TooltipContent>
          )}
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={redo}
              disabled={!canRedo}
              className={cn(
                'p-1.5 rounded-lg transition-colors',
                canRedo 
                  ? 'hover:bg-muted text-foreground' 
                  : 'text-muted-foreground/40 cursor-not-allowed'
              )}
              aria-label="Redo"
            >
              <Redo2 className="h-4 w-4" />
            </button>
          </TooltipTrigger>
          {redoLabel && (
            <TooltipContent side="bottom">
              <p>Redo: {redoLabel}</p>
            </TooltipContent>
          )}
        </Tooltip>
      </div>
    </TooltipProvider>
  );
}
