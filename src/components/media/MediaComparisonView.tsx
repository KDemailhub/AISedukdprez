import { useState, useRef } from 'react';
import { X, ZoomIn, ZoomOut, RotateCcw, Maximize2 } from 'lucide-react';
import { MediaItem } from '@/hooks/useMedia';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';

interface MediaComparisonViewProps {
  items: MediaItem[];
  onClose: () => void;
}

export function MediaComparisonView({ items, onClose }: MediaComparisonViewProps) {
  const [zoom, setZoom] = useState([1, 1]);
  const [pan, setPan] = useState([{ x: 0, y: 0 }, { x: 0, y: 0 }]);
  const [isDragging, setIsDragging] = useState<number | null>(null);
  const dragStart = useRef({ x: 0, y: 0 });

  const handleZoomIn = (idx: number) => {
    setZoom(prev => prev.map((z, i) => i === idx ? Math.min(z + 0.5, 5) : z));
  };

  const handleZoomOut = (idx: number) => {
    setZoom(prev => prev.map((z, i) => i === idx ? Math.max(z - 0.5, 0.5) : z));
  };

  const handleReset = (idx: number) => {
    setZoom(prev => prev.map((z, i) => i === idx ? 1 : z));
    setPan(prev => prev.map((p, i) => i === idx ? { x: 0, y: 0 } : p));
  };

  const handleMouseDown = (e: React.MouseEvent, idx: number) => {
    if (zoom[idx] <= 1) return;
    setIsDragging(idx);
    dragStart.current = { x: e.clientX - pan[idx].x, y: e.clientY - pan[idx].y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isDragging === null) return;
    setPan(prev => prev.map((p, i) => 
      i === isDragging 
        ? { x: e.clientX - dragStart.current.x, y: e.clientY - dragStart.current.y }
        : p
    ));
  };

  const handleMouseUp = () => {
    setIsDragging(null);
  };

  const formatSize = (size: number | null) => {
    if (!size) return '—';
    return `${(size / 1024 / 1024).toFixed(2)} MB`;
  };

  return (
    <div 
      className="fixed inset-0 z-50 bg-black/95 flex flex-col"
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-black/50">
        <h3 className="text-sm font-semibold text-white">Side-by-Side Comparison</h3>
        <button onClick={onClose} className="p-2 rounded-lg hover:bg-white/10 text-white transition-colors">
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Comparison panels */}
      <div className="flex-1 flex gap-1 p-2 min-h-0">
        {items.slice(0, 2).map((item, idx) => (
          <div key={item.id} className="flex-1 flex flex-col min-h-0 rounded-lg overflow-hidden bg-black/30 border border-border/20">
            {/* Zoom controls */}
            <div className="flex items-center justify-between px-3 py-1.5 bg-black/50">
              <span className="text-xs text-white/70 truncate max-w-[200px]">{item.display_name}</span>
              <div className="flex items-center gap-1">
                <span className="text-[10px] text-white/50">{Math.round(zoom[idx] * 100)}%</span>
                <button onClick={() => handleZoomOut(idx)} className="p-1 hover:bg-white/10 rounded text-white/70"><ZoomOut className="h-3.5 w-3.5" /></button>
                <button onClick={() => handleZoomIn(idx)} className="p-1 hover:bg-white/10 rounded text-white/70"><ZoomIn className="h-3.5 w-3.5" /></button>
                <button onClick={() => handleReset(idx)} className="p-1 hover:bg-white/10 rounded text-white/70"><RotateCcw className="h-3.5 w-3.5" /></button>
              </div>
            </div>

            {/* Media display */}
            <div 
              className={cn(
                'flex-1 flex items-center justify-center overflow-hidden',
                zoom[idx] > 1 ? 'cursor-grab' : 'cursor-default',
                isDragging === idx && 'cursor-grabbing'
              )}
              onMouseDown={(e) => handleMouseDown(e, idx)}
            >
              {item.type === 'image' ? (
                <img
                  src={item.url}
                  alt={item.display_name}
                  className="max-w-full max-h-full object-contain transition-transform"
                  style={{ 
                    transform: `scale(${zoom[idx]}) translate(${pan[idx].x / zoom[idx]}px, ${pan[idx].y / zoom[idx]}px)`,
                  }}
                  draggable={false}
                />
              ) : (
                <video src={item.url} controls className="max-w-full max-h-full" />
              )}
            </div>

            {/* Metadata */}
            <div className="px-3 py-2 bg-black/50 space-y-1">
              <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-[10px]">
                <span className="text-white/50">Type</span>
                <span className="text-white/80">{item.type}</span>
                <span className="text-white/50">Size</span>
                <span className="text-white/80">{formatSize(item.file_size)}</span>
                <span className="text-white/50">Added</span>
                <span className="text-white/80">{format(new Date(item.created_at), 'MMM d, yyyy')}</span>
                {item.tags && item.tags.length > 0 && (
                  <>
                    <span className="text-white/50">Tags</span>
                    <span className="text-white/80 truncate">{item.tags.join(', ')}</span>
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
