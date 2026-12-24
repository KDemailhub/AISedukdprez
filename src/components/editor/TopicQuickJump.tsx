import { useEffect, useMemo, useState } from 'react';
import { Search, FileText } from 'lucide-react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export interface QuickJumpTopic {
  id: string;
  title: string;
  content?: string | null;
}

interface TopicQuickJumpProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  topics: QuickJumpTopic[];
  onSelect: (topicId: string) => void;
}

const stripHtml = (html?: string | null) =>
  (html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Ctrl/Cmd+K palette for jumping between topics of the current course.
 * Read-only over already-loaded course data — no fetches, no writes.
 */
export function TopicQuickJump({ open, onOpenChange, topics, onSelect }: TopicQuickJumpProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const withText = topics.map((t) => ({ ...t, text: stripHtml(t.content) }));
    if (!q) return withText.slice(0, 50);
    return withText
      .filter(
        (t) => t.title.toLowerCase().includes(q) || t.text.toLowerCase().includes(q)
      )
      .slice(0, 50);
  }, [topics, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const choose = (id: string) => {
    onSelect(id);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg p-0 overflow-hidden gap-0">
        <div className="flex items-center gap-2 px-3 border-b border-border/60">
          <Search className="h-4 w-4 text-muted-foreground shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((i) => Math.min(i + 1, results.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((i) => Math.max(i - 1, 0));
              } else if (e.key === 'Enter' && results[activeIndex]) {
                e.preventDefault();
                choose(results[activeIndex].id);
              }
            }}
            placeholder="Jump to topic…"
            className="flex-1 bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div className="max-h-[50vh] overflow-y-auto scrollbar-thin py-1">
          {results.length === 0 && (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">No matching topics</p>
          )}
          {results.map((t, i) => (
            <button
              key={t.id}
              onMouseEnter={() => setActiveIndex(i)}
              onClick={() => choose(t.id)}
              className={cn(
                'w-full text-left px-3 py-2 flex items-start gap-2 transition-colors',
                i === activeIndex ? 'bg-muted' : 'hover:bg-muted/60'
              )}
            >
              <FileText className="h-4 w-4 mt-0.5 text-primary shrink-0" />
              <span className="min-w-0">
                <span className="block text-sm font-medium truncate">{t.title}</span>
                {t.text && (
                  <span className="block text-xs text-muted-foreground truncate">
                    {t.text.slice(0, 120)}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
        <div className="px-3 py-2 border-t border-border/60 text-[11px] text-muted-foreground">
          ↑↓ navigate · Enter open · Esc close
        </div>
      </DialogContent>
    </Dialog>
  );
}
