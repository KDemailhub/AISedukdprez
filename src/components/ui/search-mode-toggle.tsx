import { SearchMode, getNextSearchMode, getSearchModeLabel, getSearchModeDescription } from '@/lib/searchUtils';
import { Toggle } from '@/components/ui/toggle';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { TextSearch, Shuffle, Type } from 'lucide-react';
import { cn } from '@/lib/utils';

interface SearchModeToggleProps {
  mode: SearchMode;
  onModeChange: (mode: SearchMode) => void;
  className?: string;
  size?: 'default' | 'sm';
}

function getModeIcon(mode: SearchMode, iconSize: string) {
  switch (mode) {
    case 'exact':
      return <Type className={iconSize} />;
    case 'partial':
      return <TextSearch className={iconSize} />;
    case 'flexible':
      return <Shuffle className={iconSize} />;
  }
}

export function SearchModeToggle({ mode, onModeChange, className, size = 'default' }: SearchModeToggleProps) {
  const handleClick = () => {
    onModeChange(getNextSearchMode(mode));
  };

  const isSmall = size === 'sm';
  const iconSize = isSmall ? 'h-3 w-3' : 'h-4 w-4';

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Toggle
            pressed={false}
            onPressedChange={handleClick}
            variant="outline"
            size="sm"
            className={cn(
              'shrink-0 border-input bg-background hover:bg-accent',
              isSmall ? 'h-7 px-1.5' : 'h-9 px-2.5',
              className
            )}
            aria-label={`Search mode: ${getSearchModeLabel(mode)}`}
          >
            {getModeIcon(mode, iconSize)}
            {!isSmall && (
              <span className="ml-1.5 text-xs font-medium hidden sm:inline">
                {getSearchModeLabel(mode)}
              </span>
            )}
          </Toggle>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-[200px]">
          <p className="font-medium">{getSearchModeLabel(mode)} Match</p>
          <p className="text-xs text-muted-foreground">{getSearchModeDescription(mode)}</p>
          <p className="text-xs text-muted-foreground mt-1">Click to cycle modes</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
