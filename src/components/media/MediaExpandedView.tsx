import { useCallback, useEffect, useRef, useState } from 'react';
import { X, ChevronLeft, ChevronRight, Download, ExternalLink, AlertTriangle, PenLine, Link2 } from 'lucide-react';
import { MediaItem } from '@/hooks/useMedia';
import { DrawingCanvas } from '@/components/presenter/DrawingCanvas';
import { PresenterOverlays } from '@/components/presenter/PresenterOverlays';
import { shouldIgnoreShortcut } from '@/lib/keyboard';
import { fetchMediaBlob } from '@/lib/mediaBytes';
import { ModelViewer } from '@/components/media/ModelViewer';
import { ResilientMediaImage } from '@/components/media/ResilientMediaImage';

interface MediaExpandedViewProps {
  media: MediaItem | null;
  onClose: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  hasPrevious?: boolean;
  hasNext?: boolean;
  canDownload?: boolean;
  /** Enables the annotation tools (pictures only, and only when the file exists). */
  annotatable?: boolean;
  /** Set when the source item is shared read-only; shown as a badge. */
  readOnlyReason?: string | null;
  /**
   * Saves an annotation as a NEW library item. Never overwrites the source —
   * the annotate flow deliberately offers no overwrite option at all.
   */
  onSaveAnnotation?: (blob: Blob, tags: string[], ext: 'png' | 'gif') => Promise<void>;
  /** Provenance of this item, read from metadata.derived_from. */
  derivedFrom?: { id: string; name?: string } | null;
  onOpenDerivedFrom?: (mediaId: string) => void;
  /**
   * Thumbnail for a 3D model, captured on first view. Background bookkeeping:
   * the host silently ignores it when the viewer has no right to write.
   */
  onModelPoster?: (blob: Blob) => void;
}

export function MediaExpandedView({
  media,
  onClose,
  onPrevious,
  onNext,
  hasPrevious = false,
  hasNext = false,
  canDownload = true,
  annotatable = false,
  readOnlyReason = null,
  onSaveAnnotation,
  derivedFrom = null,
  onOpenDerivedFrom,
  onModelPoster,
}: MediaExpandedViewProps) {
  const [annotating, setAnnotating] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const isImage = media?.type === 'image';
  const isModel = media?.type === 'model';
  const isVideo = media?.type === 'video';
  const fileMissing = !!media?.file_missing;
  // Animated sources freeze: say so BEFORE the first stroke, not after saving.
  const looksAnimated = /\.gif$/i.test(media?.name || media?.display_name || '');
  // Models annotate exactly like pictures: marks live on the glass in front of
  // the model, and the camera is frozen while the pen is out.
  // Videos annotate like pictures: marks sit on the glass in front of the
  // playing clip, and "moving background" in the save dialog turns the replay
  // GIF into a real moving clip instead of one frozen frame.
  const canAnnotate = !!annotatable && !!onSaveAnnotation && (isImage || isModel || isVideo) && !fileMissing;

  // Any exit route must leave no capture marker behind: closing the viewer
  // unmounts this component, and this cleanup covers unusual exits
  // (Escape, browser back, route change) where React unmounts us mid-draw.
  useEffect(() => () => {
    const el = stageRef.current;
    if (el) {
      el.removeAttribute('data-drawing-capture-target');
      el.removeAttribute('data-drawing-stage');
    }
  }, []);

  // Annotating a different picture always starts clean.
  useEffect(() => { setAnnotating(false); setDownloadError(null); }, [media?.id]);

  const handleKey = useCallback((e: KeyboardEvent) => {
    if (shouldIgnoreShortcut(e) || e.repeat) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'd' && canAnnotate) {
      e.preventDefault();
      setAnnotating((v) => !v);
      return;
    }
    if (k === 'escape') {
      if (annotating) { e.preventDefault(); setAnnotating(false); }
      // With nothing active, Escape keeps its usual job (the overlay layer and
      // the host close handler still see it).
    }
  }, [annotating, canAnnotate]);

  useEffect(() => {
    if (!media) return;
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [media, handleKey]);

  if (!media) return null;

  const isDocument = media.type === 'document';
  const isPdf = isDocument && (media.name?.toLowerCase().endsWith('.pdf') || media.display_name?.toLowerCase().endsWith('.pdf'));
  const rawPublicUrl = (media as any).public_url as string | null;

  // For PDFs: render inline via iframe (native storage URLs are CORS-safe).
  const pdfViewerUrl = null;

  // For non-PDF docs: Google Docs Viewer
  const docViewerUrl = isDocument && !isPdf && media.url
    ? `https://docs.google.com/gview?url=${encodeURIComponent(media.url)}&embedded=true`
    : null;

  const handleDownload = async () => {
    if (!canDownload) return;
    setDownloadError(null);
    try {
      const blob = await fetchMediaBlob(media as any);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = media.name || media.display_name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      console.error('Download failed:', err);
      setDownloadError(err?.message || 'This file could not be downloaded.');
    }
  };

  const handleOpenInNewTab = () => {
    if (media.url) window.open(media.url, '_blank');
  };

  return (
    <div 
      className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center"
      onClick={annotating ? undefined : onClose}
    >
      {/* Close button */}
      <button
        onClick={onClose}
        className="absolute top-4 right-4 p-3 sm:p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors z-50 min-h-[44px] min-w-[44px] flex items-center justify-center"
      >
        <X className="h-6 w-6" />
      </button>

      {/* Action buttons */}
      <div className="absolute top-4 right-16 sm:right-16 flex gap-2 z-50">
        {canAnnotate && (
          <button
            onClick={(e) => { e.stopPropagation(); setAnnotating((v) => !v); }}
            aria-pressed={annotating}
            className={`p-2 rounded-lg transition-colors ${annotating ? 'bg-primary text-primary-foreground ring-2 ring-primary' : 'bg-white/10 hover:bg-white/20 text-white'}`}
            title={annotating ? 'Annotation tools are ON — click or press D to turn off' : 'Annotate this picture (D)'}
          >
            <PenLine className="h-6 w-6" />
          </button>
        )}
        {isDocument && (
          <button
            onClick={(e) => { e.stopPropagation(); handleOpenInNewTab(); }}
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
            title="Open in new tab"
          >
            <ExternalLink className="h-6 w-6" />
          </button>
        )}
        {canDownload && (
          <button
            onClick={(e) => { e.stopPropagation(); handleDownload(); }}
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
            title="Download"
          >
            <Download className="h-6 w-6" />
          </button>
        )}
      </div>

      {/* Previous button */}
      {hasPrevious && onPrevious && !annotating && (
        <button
          onClick={(e) => { e.stopPropagation(); onPrevious(); }}
          className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 p-3 sm:p-3 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors z-50 min-h-[48px] min-w-[48px] flex items-center justify-center"
        >
          <ChevronLeft className="h-7 w-7 sm:h-8 sm:w-8" />
        </button>
      )}

      {/* Next button */}
      {hasNext && onNext && !annotating && (
        <button
          onClick={(e) => { e.stopPropagation(); onNext(); }}
          className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 p-3 sm:p-3 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors z-50 min-h-[48px] min-w-[48px] flex items-center justify-center"
        >
          <ChevronRight className="h-7 w-7 sm:h-8 sm:w-8" />
        </button>
      )}

      {/* Media content.
          `relative z-10` keeps the picture ABOVE the dim backdrop of this
          overlay — the paint-order defect that made enlarged pictures render
          near-black in three other places. */}
      <div 
        ref={stageRef}
        className="relative z-10 max-w-[90vw] max-h-[90vh] flex flex-col items-center justify-center gap-3"
        onClick={(e) => e.stopPropagation()}
        {...(canAnnotate ? { 'data-drawing-stage': '1' } : {})}
        {...(annotating ? { 'data-drawing-capture-target': 'active' as const } : {})}
      >
        {media.type === 'image' ? (
          <ResilientMediaImage
            src={media.url}
            alt={media.display_name}
            className="max-w-full max-h-[90vh] object-contain rounded-lg"
            data-capture-media="1"
            referrerPolicy="no-referrer"
          />
        ) : isModel ? (
          <ModelViewer
            url={media.url || ''}
            name={media.name || media.display_name}
            fileSize={media.file_size}
            posterUrl={media.poster_url ?? null}
            cameraLocked={annotating}
            className="relative w-[86vw] h-[80vh] max-w-full rounded-lg bg-neutral-900"
            onPoster={onModelPoster}
          />
        ) : media.type === 'video' ? (
          <video
            src={media.url}
            controls
            autoPlay
            loop={annotating}
            crossOrigin="anonymous"
            data-capture-media="1"
            className="max-w-full max-h-[90vh] rounded-lg"
          />
        ) : isPdf ? (
          <>
            <iframe
              src={pdfViewerUrl || media.url}
              title={media.display_name}
              className="w-[80vw] h-[78vh] rounded-lg bg-white"
              style={{ border: 'none' }}
            />
            <div className="flex items-center gap-3 text-white/80 text-sm">
              <AlertTriangle className="h-4 w-4" />
              <span>For full viewing, download the document</span>
              {canDownload && (
                <button onClick={handleDownload} className="px-3 py-1 bg-primary text-primary-foreground rounded-md text-xs">
                  Download
                </button>
              )}
            </div>
          </>
        ) : docViewerUrl ? (
          <>
            <iframe
              src={docViewerUrl}
              title={media.display_name}
              className="w-[80vw] h-[78vh] rounded-lg bg-white"
              style={{ border: 'none' }}
            />
            <div className="flex items-center gap-3 text-white/80 text-sm">
              <AlertTriangle className="h-4 w-4" />
              <span>For full viewing, download the document</span>
              {canDownload && (
                <button onClick={handleDownload} className="px-3 py-1 bg-primary text-primary-foreground rounded-md text-xs">
                  Download
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="w-[80vw] h-[85vh] rounded-lg bg-white flex flex-col items-center justify-center gap-4 text-muted-foreground">
            <p>Unable to preview this document.</p>
            <div className="flex gap-2">
              <button onClick={handleOpenInNewTab} className="px-4 py-2 bg-primary text-primary-foreground rounded-lg">
                Open in new tab
              </button>
              {canDownload && (
                <button onClick={handleDownload} className="px-4 py-2 bg-secondary text-secondary-foreground rounded-lg">
                  Download
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Animated source notice — shown before the first stroke. */}
      {annotating && (looksAnimated || isVideo) && (
        <div
          data-capture-ignore="1"
          className="absolute top-20 left-1/2 -translate-x-1/2 z-[10040] rounded-full bg-neutral-900/95 px-4 py-2 text-xs text-white ring-2 ring-white"
        >
          {isVideo
            ? 'Stills save the current frame. For a moving clip, tick "moving background" on the replay GIF.'
            : 'This animation will be frozen at the current frame in anything you save.'}
        </div>
      )}

      {/* Caption */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 glass-panel px-4 py-2 rounded-lg" data-capture-ignore="1">
        <p className="text-sm text-white">{media.display_name}</p>
        {readOnlyReason && (
          <p className="text-[11px] text-white/70" data-testid="read-only-reason">{readOnlyReason}</p>
        )}
        {downloadError && (
          <p className="text-[11px] text-destructive" data-testid="download-error">{downloadError}</p>
        )}
        {derivedFrom && (
          <button
            onClick={(e) => { e.stopPropagation(); onOpenDerivedFrom?.(derivedFrom.id); }}
            className="mt-1 flex items-center gap-1 text-xs text-white/70 hover:text-white underline underline-offset-2"
          >
            <Link2 className="h-3 w-3" />
            Derived from {derivedFrom.name || 'another picture'}
          </button>
        )}
        {media.tags && media.tags.length > 0 && (
          <div className="flex gap-1 mt-1 justify-center">
            {media.tags.map((tag) => (
              <span key={tag} className="text-xs bg-primary/30 text-primary px-2 py-0.5 rounded">
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Drawing tools over the enlarged picture — same tools, same exports. */}
      {annotating && canAnnotate && (
        <DrawingCanvas
          onClose={() => setAnnotating(false)}
          onSave={onSaveAnnotation}
          currentMedia={media}
          currentTopic={{ title: media.display_name || media.name }}
        />
      )}

      {/* Laser / spotlight, off while the drawing tools are open. */}
      <PresenterOverlays enabled={!annotating} />
    </div>
  );
}
