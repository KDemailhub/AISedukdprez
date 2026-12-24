import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, ChevronLeft, ChevronRight } from 'lucide-react';
import { ResilientMediaImage } from '@/components/media/ResilientMediaImage';
import { shouldIgnoreShortcut } from '@/lib/keyboard';
export type SlideImageSelection = { url: string; name: string; list: { url: string; name: string }[]; idx: number };
export function SlideImageViewer({ image, onChange }: { image: SlideImageSelection; onChange: (image: SlideImageSelection | null) => void }) {
  const move = (delta: number) => {
    const idx = image.idx + delta;
    if (idx >= 0 && idx < image.list.length) onChange({ ...image.list[idx], list: image.list, idx });
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (shouldIgnoreShortcut(e) || e.defaultPrevented) return;
      if (!['Escape', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.key === 'Escape') onChange(null); else move(e.key === 'ArrowRight' ? 1 : -1);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [image, onChange]);
  return createPortal(<div role="dialog" aria-label="Enlarged slide image" className="fixed inset-0 z-[10010] flex items-center justify-center bg-black/95" onClick={() => onChange(null)}>
    <ResilientMediaImage data-drawing-capture-target="active" data-capture-media="1" src={image.url} alt={image.name} referrerPolicy="no-referrer" className="relative z-10 max-w-[92vw] max-h-[86vh] object-contain" onClick={e => e.stopPropagation()} />
    <button data-capture-ignore="1" aria-label="Close image" onClick={() => onChange(null)} className="absolute z-20 top-4 right-4 min-h-[44px] min-w-[44px] rounded-lg bg-black/80 text-white flex items-center justify-center"><X /></button>
    {image.list.length > 1 && <>
      <button data-capture-ignore="1" aria-label="Previous image" disabled={image.idx === 0} onClick={e => { e.stopPropagation(); move(-1); }} className="absolute z-20 left-2 min-h-[44px] min-w-[44px] bg-black/80 text-white rounded-full disabled:opacity-30"><ChevronLeft className="mx-auto" /></button>
      <button data-capture-ignore="1" aria-label="Next image" disabled={image.idx === image.list.length - 1} onClick={e => { e.stopPropagation(); move(1); }} className="absolute z-20 right-2 min-h-[44px] min-w-[44px] bg-black/80 text-white rounded-full disabled:opacity-30"><ChevronRight className="mx-auto" /></button>
    </>}
  </div>, document.fullscreenElement || document.body);
}
