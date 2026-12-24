import { ArrowUpDown, Calendar, FileText, HardDrive } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';

export type SortOption = 'date-desc' | 'date-asc' | 'name-asc' | 'name-desc' | 'size-desc' | 'size-asc';

interface MediaSortDropdownProps {
  value: SortOption;
  onChange: (value: SortOption) => void;
}

const sortLabels: Record<SortOption, string> = {
  'date-desc': 'Newest First',
  'date-asc': 'Oldest First',
  'name-asc': 'Name A-Z',
  'name-desc': 'Name Z-A',
  'size-desc': 'Largest First',
  'size-asc': 'Smallest First',
};

export function MediaSortDropdown({ value, onChange }: MediaSortDropdownProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2 text-xs">
          <ArrowUpDown className="h-3 w-3" />
          {sortLabels[value]}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="bg-popover border-border z-50">
        <DropdownMenuItem onClick={() => onChange('date-desc')} className="gap-2 text-xs">
          <Calendar className="h-3 w-3" />
          Newest First
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onChange('date-asc')} className="gap-2 text-xs">
          <Calendar className="h-3 w-3" />
          Oldest First
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onChange('name-asc')} className="gap-2 text-xs">
          <FileText className="h-3 w-3" />
          Name A-Z
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onChange('name-desc')} className="gap-2 text-xs">
          <FileText className="h-3 w-3" />
          Name Z-A
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onChange('size-desc')} className="gap-2 text-xs">
          <HardDrive className="h-3 w-3" />
          Largest First
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onChange('size-asc')} className="gap-2 text-xs">
          <HardDrive className="h-3 w-3" />
          Smallest First
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
