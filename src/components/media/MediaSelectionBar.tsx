import { Download, Tag, Trash2, X, CheckSquare, Square, Folder, FolderMinus, Copy } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from '@/components/ui/tooltip';

interface MediaSelectionBarProps {
  selectedCount: number;
  totalCount: number;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onDownload: () => void;
  onBulkTag: () => void;
  onBulkDelete: () => void;
  isDownloading: boolean;
  isAuthenticated: boolean;
  canDownload?: boolean;
  allSelected: boolean;
  hasFilters: boolean;
  selectedFolderId?: string | null;
  onRemoveFromFolder?: () => void;
  onCopyToFolder?: () => void;
}

export function MediaSelectionBar({
  selectedCount,
  totalCount,
  onSelectAll,
  onDeselectAll,
  onDownload,
  onBulkTag,
  onBulkDelete,
  isDownloading,
  isAuthenticated,
  canDownload = true,
  allSelected,
  hasFilters,
  selectedFolderId,
  onRemoveFromFolder,
  onCopyToFolder,
}: MediaSelectionBarProps) {
  return (
    <TooltipProvider delayDuration={300}>
      <div className="glass-panel-elevated border-b border-border/50 px-3 sm:px-4 py-2 flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            onClick={allSelected ? onDeselectAll : onSelectAll}
            className="flex items-center gap-1.5 sm:gap-2 text-sm hover:text-primary transition-colors min-h-[44px] sm:min-h-0 flex-shrink-0"
          >
            {allSelected && totalCount > 0 ? (
              <CheckSquare className="h-4 w-4" />
            ) : (
              <Square className="h-4 w-4" />
            )}
            <span className="hidden sm:inline">
              {allSelected && totalCount > 0 ? 'Deselect All' : 'Select All'}
            </span>
            {hasFilters && <span className="text-xs text-muted-foreground hidden sm:inline">(visible)</span>}
          </button>
          
          {selectedCount > 0 && (
            <span className="text-xs sm:text-sm text-muted-foreground truncate">
              {selectedCount}/{totalCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap justify-end">
          {selectedCount > 0 && (
            <>
              {canDownload && isAuthenticated && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={onDownload}
                      disabled={isDownloading}
                      className="flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-sm transition-colors disabled:opacity-50 min-h-[44px] sm:min-h-0"
                    >
                      <Download className={`h-4 w-4 ${isDownloading ? 'animate-bounce' : ''}`} />
                      <span className="hidden sm:inline">{isDownloading ? 'Downloading...' : 'Download ZIP'}</span>
                    </button>
                  </TooltipTrigger>
                  <TooltipContent className="sm:hidden"><p>Download ZIP</p></TooltipContent>
                </Tooltip>
              )}

              {isAuthenticated && (
                <>
                  {onCopyToFolder && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          onClick={onCopyToFolder}
                          className="flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-sm transition-colors min-h-[44px] sm:min-h-0"
                        >
                          <Copy className="h-4 w-4" />
                          <span className="hidden sm:inline">Copy to Folder</span>
                        </button>
                      </TooltipTrigger>
                      <TooltipContent className="sm:hidden"><p>Copy to Folder</p></TooltipContent>
                    </Tooltip>
                  )}

                  {selectedFolderId && onRemoveFromFolder && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          onClick={onRemoveFromFolder}
                          className="flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-sm transition-colors min-h-[44px] sm:min-h-0"
                        >
                          <FolderMinus className="h-4 w-4" />
                          <span className="hidden sm:inline">Remove from Folder</span>
                        </button>
                      </TooltipTrigger>
                      <TooltipContent className="sm:hidden"><p>Remove from Folder</p></TooltipContent>
                    </Tooltip>
                  )}

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        onClick={onBulkTag}
                        className="flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-sm transition-colors min-h-[44px] sm:min-h-0"
                      >
                        <Tag className="h-4 w-4" />
                        <span className="hidden sm:inline">Add Tags</span>
                      </button>
                    </TooltipTrigger>
                    <TooltipContent className="sm:hidden"><p>Add Tags</p></TooltipContent>
                  </Tooltip>

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        onClick={onBulkDelete}
                        className="flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg bg-destructive/10 hover:bg-destructive/20 text-destructive text-sm transition-colors min-h-[44px] sm:min-h-0"
                      >
                        <Trash2 className="h-4 w-4" />
                        <span className="hidden sm:inline">Delete</span>
                      </button>
                    </TooltipTrigger>
                    <TooltipContent className="sm:hidden"><p>Delete</p></TooltipContent>
                  </Tooltip>
                </>
              )}

              <button
                onClick={onDeselectAll}
                className="p-1.5 hover:bg-muted rounded transition-colors min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center"
                title="Clear selection"
              >
                <X className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}
