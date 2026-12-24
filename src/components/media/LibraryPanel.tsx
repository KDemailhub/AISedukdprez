import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';

/** Docked panels keep both drag source and drop destination interactive. */
export function LibraryPanel({ open, onOpenChange, docked, title, children }: {
  open: boolean; onOpenChange: (open: boolean) => void; docked: boolean; title: string; children: ReactNode;
}) {
  if (docked) return open ? (
    <section aria-label={`${title} panel`} className="w-60 shrink-0 min-h-0 border-r border-border bg-background flex flex-col [&_aside]:w-full [&_aside]:min-h-0 [&_aside]:flex-1 [&>div.glass-panel]:w-full [&>div.glass-panel]:min-h-0 [&>div.glass-panel]:flex-1">
      <div className="flex items-center justify-between px-3 border-b border-border/50">
        <h2 className="font-semibold text-sm">{title}</h2>
        <button aria-label={`Close ${title.toLowerCase()} panel`} onClick={() => onOpenChange(false)} className="min-w-[44px] min-h-[44px] flex items-center justify-center"><X className="h-4 w-4" /></button>
      </div>
      {children}
    </section>
  ) : null;
  return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent side="left" className="w-[min(340px,90vw)] p-0 flex flex-col h-[100dvh] [&_aside]:w-full [&_aside]:min-h-0 [&_aside]:flex-1 [&>div.glass-panel]:w-full [&>div.glass-panel]:min-h-0 [&>div.glass-panel]:flex-1">
      <SheetHeader className="p-4 pr-14 border-b"><SheetTitle>{title}</SheetTitle></SheetHeader>
      {children}
    </SheetContent>
  </Sheet>;
}
