import { useState, useMemo, useRef, useEffect } from 'react';
import { Search, X, Check } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { SearchModeToggle } from '@/components/ui/search-mode-toggle';
import { matchesSearch, SearchMode } from '@/lib/searchUtils';

interface SearchableTagInputProps {
  allTags: string[];
  selectedTags: string[];
  onTagAdd: (tag: string) => void;
  onTagRemove: (tag: string) => void;
  placeholder?: string;
  allowCreate?: boolean;
  className?: string;
}

export function SearchableTagInput({
  allTags,
  selectedTags,
  onTagAdd,
  onTagRemove,
  placeholder = 'Search or add tags...',
  allowCreate = true,
  className,
}: SearchableTagInputProps) {
  const [search, setSearch] = useState('');
  const [searchMode, setSearchMode] = useState<SearchMode>('partial');
  const [isOpen, setIsOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Filter tags based on search and mode
  const filteredTags = useMemo(() => {
    if (!search.trim()) return allTags.filter(t => !selectedTags.includes(t));
    
    return allTags.filter(tag => {
      if (selectedTags.includes(tag)) return false;
      return matchesSearch(search, { mode: searchMode, fields: [tag] });
    });
  }, [allTags, search, searchMode, selectedTags]);

  // Check if the search term is a new tag
  const isNewTag = useMemo(() => {
    if (!search.trim()) return false;
    const normalized = search.toLowerCase().trim();
    return !allTags.includes(normalized) && !selectedTags.includes(normalized);
  }, [search, allTags, selectedTags]);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleAddTag = (tag: string) => {
    const normalized = tag.toLowerCase().trim();
    if (normalized && !selectedTags.includes(normalized)) {
      onTagAdd(normalized);
      setSearch('');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && search.trim()) {
      e.preventDefault();
      if (filteredTags.length > 0) {
        handleAddTag(filteredTags[0]);
      } else if (allowCreate && isNewTag) {
        handleAddTag(search);
      }
    }
  };

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      {/* Selected Tags */}
      {selectedTags.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-2">
          {selectedTags.map(tag => (
            <Badge key={tag} variant="secondary" className="gap-1 text-xs">
              {tag}
              <button onClick={() => onTagRemove(tag)} className="hover:text-destructive">
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}

      {/* Search Input with Mode Toggle */}
      <div className="relative flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            ref={inputRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onFocus={() => setIsOpen(true)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className="pl-10 pr-4"
          />
        </div>
        <SearchModeToggle mode={searchMode} onModeChange={setSearchMode} />
      </div>

      {/* Dropdown */}
      {isOpen && (search.trim() || filteredTags.length > 0) && (
        <div className="absolute z-50 mt-1 w-full max-h-48 overflow-y-auto rounded-lg border border-border bg-popover shadow-lg">
          {filteredTags.slice(0, 15).map(tag => (
            <button
              key={tag}
              onClick={() => handleAddTag(tag)}
              className="w-full px-3 py-2 text-left text-sm hover:bg-muted transition-colors flex items-center justify-between"
            >
              <span>{tag}</span>
              <Check className="h-3 w-3 opacity-0 group-hover:opacity-100" />
            </button>
          ))}
          
          {/* Create new tag option */}
          {allowCreate && isNewTag && (
            <button
              onClick={() => handleAddTag(search)}
              className="w-full px-3 py-2 text-left text-sm bg-primary/10 hover:bg-primary/20 transition-colors text-primary"
            >
              Create tag: <strong>"{search.toLowerCase().trim()}"</strong>
            </button>
          )}

          {filteredTags.length === 0 && !isNewTag && (
            <div className="px-3 py-2 text-sm text-muted-foreground">
              No matching tags
            </div>
          )}
        </div>
      )}
    </div>
  );
}
