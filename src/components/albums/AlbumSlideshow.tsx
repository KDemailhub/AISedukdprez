import { useState, useEffect, useCallback, useRef } from 'react';
import { MediaItem } from '@/hooks/useMedia';
import { 
  X, ChevronLeft, ChevronRight, Play, Pause, 
  Maximize, Minimize, Clock
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { shouldIgnoreShortcut } from '@/lib/keyboard';

interface AlbumSlideshowProps {
  albumName: string;
  media: MediaItem[];
  initialIndex?: number;
  onClose: () => void;
}

type TransitionType = 'fade' | 'slide';

export function AlbumSlideshow({ albumName, media, initialIndex = 0, onClose }: AlbumSlideshowProps) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [isPlaying, setIsPlaying] = useState(false);
  const [interval, setIntervalValue] = useState(5000); // 5 seconds default
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [transition, setTransition] = useState<TransitionType>('fade');
  const [isTransitioning, setIsTransitioning] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const filmstripRef = useRef<HTMLDivElement>(null);
  const autoplayTimerRef = useRef<number | null>(null);

  const currentMedia = media[currentIndex];

  // Auto-scroll filmstrip to show current item
  useEffect(() => {
    if (filmstripRef.current) {
      const thumbnails = filmstripRef.current.querySelectorAll('[data-thumbnail]');
      const currentThumbnail = thumbnails[currentIndex] as HTMLElement;
      if (currentThumbnail) {
        currentThumbnail.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }
    }
  }, [currentIndex]);

  const goToSlide = useCallback((index: number) => {
    if (index === currentIndex || isTransitioning) return;
    
    setIsTransitioning(true);
    setTimeout(() => {
      setCurrentIndex(index);
      setTimeout(() => setIsTransitioning(false), 300);
    }, 150);
  }, [currentIndex, isTransitioning]);

  const goNext = useCallback(() => {
    const nextIndex = currentIndex < media.length - 1 ? currentIndex + 1 : 0;
    goToSlide(nextIndex);
  }, [currentIndex, media.length, goToSlide]);

  const goPrevious = useCallback(() => {
    const prevIndex = currentIndex > 0 ? currentIndex - 1 : media.length - 1;
    goToSlide(prevIndex);
  }, [currentIndex, media.length, goToSlide]);

  // Autoplay logic
  useEffect(() => {
    if (isPlaying) {
      autoplayTimerRef.current = window.setInterval(goNext, interval);
    } else {
      if (autoplayTimerRef.current) {
        clearInterval(autoplayTimerRef.current);
        autoplayTimerRef.current = null;
      }
    }

    return () => {
      if (autoplayTimerRef.current) {
        clearInterval(autoplayTimerRef.current);
      }
    };
  }, [isPlaying, interval, goNext]);

  // Keyboard controls
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (shouldIgnoreShortcut(e)) return;
      switch (e.key) {
        case 'ArrowLeft':
          goPrevious();
          break;
        case 'ArrowRight':
          goNext();
          break;
        case ' ':
          e.preventDefault();
          setIsPlaying(p => !p);
          break;
        case 'Escape':
          if (isFullscreen) {
            document.exitFullscreen();
          } else {
            onClose();
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [goPrevious, goNext, isFullscreen, onClose]);

  // Touch/swipe support
  const touchStartX = useRef<number | null>(null);
  
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    
    const touchEndX = e.changedTouches[0].clientX;
    const diff = touchStartX.current - touchEndX;
    
    if (Math.abs(diff) > 50) {
      if (diff > 0) {
        goNext();
      } else {
        goPrevious();
      }
    }
    
    touchStartX.current = null;
  };

  // Fullscreen handling
  const toggleFullscreen = async () => {
    if (!document.fullscreenElement) {
      await containerRef.current?.requestFullscreen();
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen();
      setIsFullscreen(false);
    }
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  return (
    <div 
      ref={containerRef}
      className="fixed inset-0 z-[100] bg-black flex flex-col"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Top controls bar */}
      <div className="absolute top-0 left-0 right-0 z-50 p-4 flex items-center justify-between bg-gradient-to-b from-black/70 to-transparent">
        <div className="flex items-center gap-3">
          <h2 className="text-white font-medium">{albumName}</h2>
          <span className="text-white/70 text-sm">
            {currentIndex + 1} / {media.length}
          </span>
        </div>
        
        <div className="flex items-center gap-2">
          {/* Autoplay controls */}
          <button
            onClick={() => setIsPlaying(!isPlaying)}
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
          >
            {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
          </button>
          
          {/* Interval selector */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors flex items-center gap-1">
                <Clock className="h-4 w-4" />
                <span className="text-sm">{interval / 1000}s</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onClick={() => setIntervalValue(3000)}>3 seconds</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setIntervalValue(5000)}>5 seconds</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setIntervalValue(10000)}>10 seconds</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Fullscreen */}
          <button
            onClick={toggleFullscreen}
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
          </button>
          
          {/* Close */}
          <button
            onClick={onClose}
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
            title="Close (Esc)"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Main media area */}
      <div className="flex-1 flex items-center justify-center relative overflow-hidden">
        {/* Previous arrow */}
        <button
          onClick={goPrevious}
          className="absolute left-2 sm:left-4 z-40 p-3 min-h-[44px] min-w-[44px] rounded-full bg-black/50 hover:bg-black/70 text-white transition-colors"
          title="Previous (←)"
        >
          <ChevronLeft className="h-6 w-6 sm:h-8 sm:w-8" />
        </button>

        {/* Media display */}
        <div 
          className={cn(
            "max-w-[90vw] max-h-[calc(100dvh-200px)] transition-opacity duration-300",
            isTransitioning ? "opacity-0" : "opacity-100"
          )}
        >
          {currentMedia?.type === 'image' ? (
            <img
              src={currentMedia.url}
              alt={currentMedia.display_name}
              className="max-w-full max-h-[calc(100dvh-200px)] object-contain rounded-lg"
              referrerPolicy="no-referrer"
              onError={(e) => { e.currentTarget.alt = 'Image unavailable'; e.currentTarget.className += ' bg-muted p-8'; }}
            />
          ) : (
            <video
              key={currentMedia?.id}
              src={currentMedia?.url}
              controls
              autoPlay
              className="max-w-full max-h-[calc(100dvh-200px)] rounded-lg"
            />
          )}
        </div>

        {/* Next arrow */}
        <button
          onClick={goNext}
          className="absolute right-2 sm:right-4 z-40 p-3 min-h-[44px] min-w-[44px] rounded-full bg-black/50 hover:bg-black/70 text-white transition-colors"
          title="Next (→)"
        >
          <ChevronRight className="h-6 w-6 sm:h-8 sm:w-8" />
        </button>
      </div>

      {/* Caption */}
      <div className="text-center py-2">
        <p className="text-white/80 text-sm">{currentMedia?.display_name}</p>
      </div>

      {/* Filmstrip */}
      <div className="bg-black/80 border-t border-white/10 p-3">
        <div 
          ref={filmstripRef}
          className="flex items-center gap-2 overflow-x-auto scrollbar-thin pb-2"
        >
          {media.map((item, index) => (
            <button
              key={item.id}
              data-thumbnail
              onClick={() => goToSlide(index)}
              className={cn(
                "flex-shrink-0 w-20 h-14 rounded-lg overflow-hidden border-2 transition-all",
                index === currentIndex 
                  ? "border-primary ring-2 ring-primary/50 scale-105" 
                  : "border-transparent opacity-60 hover:opacity-100"
              )}
            >
              {item.type === 'image' ? (
                <img
                  src={item.url}
                  alt={item.display_name}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                />
              ) : (
                <video
                  src={item.url}
                  className="w-full h-full object-cover"
                  muted
                />
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
