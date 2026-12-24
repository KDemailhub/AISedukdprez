import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { sanitizeHtml } from '@/lib/sanitizeHtml';
import { isStageHtml } from '@/components/editor/StagePlacementLayer';
import { TextTemplateStyle } from '@/components/presentation/TextTemplateStyle';
import { authoringScale, markZoomableImages, collectSlideImages, slideImageFromTarget } from '@/lib/authoringLayout';
import { useHtmlMediaResolver } from '@/hooks/useSignedMediaUrl';
import { SlideImageViewer, type SlideImageSelection } from '@/components/presentation/SlideImageViewer';
import { cn } from '@/lib/utils';

const BASE_W = 1600;
const BASE_H = 900;

interface PodcastTopicSlideProps {
  title: string;
  content?: string | null;
  textTemplate?: string | null;
  className?: string;
  allowEnlarge?: boolean;
  onImageClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
}

/**
 * The authored slide, shown in REGULAR podcast mode.
 *
 * Regular used to be narration-only: when no sentence-linked picture was on
 * screen it fell back to a bare title card, so everything an author placed on
 * the slide (free-placement layout, embedded pictures, text style) was visible
 * in Canvas but invisible in Regular. Same recipe as the cinematic presenter —
 * lay out once at 1600x900, scale the whole box — so a slide wraps identically
 * in the editor, Presenter, Canvas and here.
 *
 * Embedded media addresses are stored canonically and the bucket is private, so
 * the HTML MUST go through `useHtmlMediaResolver` before it is rendered or every
 * embedded image shows as broken.
 */
export function PodcastTopicSlide({
  title,
  content,
  textTemplate,
  className,
  onImageClick,
  allowEnlarge = false,
}: PodcastTopicSlideProps) {
  const [image, setImage] = useState<SlideImageSelection | null>(null);
  const handleImageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (onImageClick) { onImageClick(e); return; }
    if (!allowEnlarge) return;
    const clicked = slideImageFromTarget(e.target);
    if (!clicked) return;
    const list = collectSlideImages(e.currentTarget);
    const idx = list.findIndex(item => item.url === clicked.getAttribute('src'));
    if (idx < 0) return;
    e.stopPropagation(); setImage({ ...list[idx], list, idx });
  };
  useLayoutEffect(() => { setImage(null); }, [content, title]);
  const hostRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);

  const htmls = useMemo(() => [content || ''], [content]);
  const resolveHtml = useHtmlMediaResolver(htmls);

  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setScale(Math.min(r.width / BASE_W, r.height / BASE_H));
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => { ro.disconnect(); window.removeEventListener('resize', measure); };
  }, []);

  const cleanHtml = sanitizeHtml(resolveHtml(content || ''));
  const html = allowEnlarge || onImageClick ? markZoomableImages(cleanHtml) : cleanHtml;
  const stage = isStageHtml(content || '');

  return (
    <>
    {image && <SlideImageViewer image={image} onChange={setImage} />}
    <div ref={hostRef} className={cn('relative w-full h-full overflow-hidden', className)}>
      <div
        className="absolute left-1/2 top-1/2 origin-center inkd-text-template"
        style={{
          width: BASE_W,
          height: BASE_H,
          transform: `translate(-50%, -50%) scale(${scale || 0.0001})`,
          visibility: scale ? 'visible' : 'hidden',
        }}
      >
        <TextTemplateStyle templateId={textTemplate || undefined} />
        {stage ? (
          <div className="relative w-full h-full text-foreground">
            <div
              className="w-full h-full"
              onClick={handleImageClick}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          </div>
        ) : (
          <div className="relative w-full h-full p-16 pb-28 flex flex-col text-foreground">
            <h1 className="text-7xl font-bold mb-8 tracking-tight">{title}</h1>
            <div className="flex-1 overflow-hidden pr-4">
              <div
                className="prose prose-invert max-w-none inkd-slide-content cursor-zoom-in"
                style={{ width: 736, zoom: authoringScale(BASE_W - 128, 736) }}
                onClick={handleImageClick}
                dangerouslySetInnerHTML={{ __html: html }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
    </>
  );
}
