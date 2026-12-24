import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { FileText } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { BokehMotes } from './BokehMotes';

export interface StageMedia {
  id?: string;
  url: string;
  type: 'image' | 'video' | 'document';
  display_name?: string;
}

interface StageFrameProps {
  media: StageMedia | null;
  caption?: string | null;
  kicker?: string | null;
  subtitle?: string | null;
  subtitleProgress?: number;
  className?: string;
  /** Optional element rendered when there is no media (e.g. a topic card). */
  emptyContent?: React.ReactNode;
  /** Renders the video/media element itself. Pass a ref-attached <video/> so
   *  callers keep controls. Falls back to a simple auto-play video. */
  renderVideo?: (media: StageMedia) => React.ReactNode;
  /** Skip the blurred backdrop (e.g. when caller manages its own). */
  noBackdrop?: boolean;
  /** Preload this URL invisibly so the next transition is instant. */
  preloadUrl?: string | null;
  /** Disable Ken Burns pan (useful for grids or short holds). */
  disableKenBurns?: boolean;
  /** Compact supporting waveform for podcast/presenter narration. */
  showWaveform?: boolean;
  /** Ambient bokeh light motes drifting across the stage. Off by default. */
  showMotes?: boolean;
}

type MediaShape = 'portrait' | 'landscape' | 'square' | 'unknown';

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function readableTone(rgb: { r: number; g: number; b: number }) {
  return `${rgb.r} ${rgb.g} ${rgb.b}`;
}

function getShape(aspect: number | null): MediaShape {
  if (!aspect) return 'unknown';
  if (aspect < 0.82) return 'portrait';
  if (aspect > 1.22) return 'landscape';
  return 'square';
}

function Waveform({ active }: { active: boolean }) {
  return (
    <div className="flex h-8 items-end justify-center gap-1" aria-hidden>
      {Array.from({ length: 28 }).map((_, i) => {
        const h = 24 + ((i * 17) % 48);
        return (
          <span
            key={i}
            className={cn('w-1 rounded-full bg-primary/70', active && 'stage-wave-bar')}
            style={{ height: `${h}%`, animationDelay: `${i * 55}ms` }}
          />
        );
      })}
    </div>
  );
}

/**
 * Prezi-style presentation stage. Any media (portrait, landscape, doc) is
 * centered inside a fixed frame with a blurred fill of the same asset so
 * every slide has uniform visual weight. Layered with a soft vignette and
 * a spring-eased enter animation.
 */
export function StageFrame({
  media, caption, kicker, subtitle, subtitleProgress = 0, className, emptyContent, renderVideo, noBackdrop, preloadUrl, disableKenBurns, showWaveform, showMotes,
}: StageFrameProps) {
  const key = media?.id || media?.url || 'empty';
  const reduce = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const [aspect, setAspect] = useState<number | null>(null);
  const [tone, setTone] = useState('59 130 246');
  // The retry address is stored, not recomputed in render: a Date.now() src built during render
  // changes on every parallax re-render and makes the picture re-download and flicker.
  const [imageSrc, setImageSrc] = useState<string | null>(media?.url ?? null);
  const [imageRetried, setImageRetried] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setAspect(null);
    setTone('59 130 246');
    setImageSrc(media?.url ?? null);
    setImageRetried(false);
    setImageFailed(false);
  }, [media?.url]);


  useEffect(() => {
    if (reduce) return;
    const el = rootRef.current;
    if (!el) return;
    let raf = 0;
    const onMove = (e: MouseEvent) => {
      const r = el.getBoundingClientRect();
      const cx = (e.clientX - r.left) / r.width - 0.5;
      const cy = (e.clientY - r.top) / r.height - 0.5;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setParallax({ x: cx, y: cy }));
    };
    el.addEventListener('mousemove', onMove);
    return () => { el.removeEventListener('mousemove', onMove); cancelAnimationFrame(raf); };
  }, [reduce]);

  const kenBurns = !reduce && !disableKenBurns && media?.type === 'image';
  const shape = getShape(aspect);
  const progress = clamp(subtitleProgress, 0, 1);

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (img.naturalWidth && img.naturalHeight) setAspect(img.naturalWidth / img.naturalHeight);

    // Best-effort ambient color extraction. Cross-origin images may refuse
    // canvas reads; the fallback tone keeps the stage deterministic.
    try {
      const canvas = document.createElement('canvas');
      const size = 24;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, size, size);
      const { data } = ctx.getImageData(0, 0, size, size);
      let r = 0, g = 0, b = 0, count = 0;
      for (let i = 0; i < data.length; i += 16) {
        const alpha = data[i + 3];
        if (alpha < 128) continue;
        r += data[i]; g += data[i + 1]; b += data[i + 2]; count += 1;
      }
      if (count > 0) {
        setTone(readableTone({
          r: Math.round(r / count),
          g: Math.round(g / count),
          b: Math.round(b / count),
        }));
      }
    } catch {}
  };

  const mediaShellClass = cn(
    'relative flex items-center justify-center w-full h-full min-h-0 overflow-hidden',
    shape === 'portrait' && 'max-w-[72%] sm:max-w-[58%]',
    shape === 'square' && 'max-w-[84%]',
    (shape === 'landscape' || shape === 'unknown') && 'max-w-[94%]',
  );

  const imageClass = cn(
    'block w-auto h-auto max-w-full max-h-full object-contain shadow-2xl ring-1 ring-white/10',
    shape === 'portrait' && 'rounded-[2rem] border-[10px] border-black/45 bg-black/30',
    shape === 'square' && 'rounded-2xl',
    (shape === 'landscape' || shape === 'unknown') && 'rounded-xl',
  );

  return (
    <div
      ref={rootRef}
      data-drawing-capture-target="stage"
      className={cn('relative w-full h-full overflow-hidden stage-frame-premium', className)}
      style={{ ['--stage-tone' as any]: tone }}
    >
      {/* Invisible preloader for next slide's media */}
      {preloadUrl && <link rel="preload" as="image" href={preloadUrl} />}
      {/* Blurred backdrop (uses hero image as fill) */}
      {media?.type === 'image' && !noBackdrop && (
        <div
          aria-hidden
          data-capture-ignore="1"
          className="absolute inset-0 scale-110"
          style={{
            backgroundImage: `url(${media.url})`,
            backgroundSize: shape === 'portrait' ? '120% auto' : 'cover',
            backgroundPosition: 'center',
            filter: 'blur(34px) saturate(1.22) brightness(0.58)',
            transform: `scale(${shape === 'portrait' ? 1.28 : 1.2}) translate3d(${parallax.x * -22}px, ${parallax.y * -22}px, 0)`,
            transition: 'transform 400ms cubic-bezier(.2,.7,.2,1)',
          }}
        />
      )}
      <div
        aria-hidden
        data-capture-ignore="1"
        className="absolute inset-0 pointer-events-none opacity-70"
        style={{
          background: `radial-gradient(circle at ${50 + parallax.x * 10}% ${42 + parallax.y * 10}%, rgb(${tone} / 0.42), transparent 34%), linear-gradient(135deg, rgb(${tone} / 0.24), transparent 42%)`,
          mixBlendMode: 'screen',
        }}
      />
      {/* Vignette */}
      <div
        aria-hidden
        data-capture-ignore="1"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            `radial-gradient(ellipse at center, transparent 0%, transparent 52%, rgba(0,0,0,0.62) 100%), linear-gradient(180deg, rgba(0,0,0,0.18), rgba(0,0,0,0.42))`,
        }}
      />
      {/* Film grain (SVG turbulence, subtle) */}
      <div
        aria-hidden
        data-capture-ignore="1"
        className="absolute inset-0 pointer-events-none mix-blend-overlay opacity-[0.06]"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)' opacity='0.6'/></svg>\")",
          backgroundSize: '160px 160px',
        }}
      />
      {showMotes && <div aria-hidden data-capture-ignore="1" className="absolute inset-0 pointer-events-none"><BokehMotes tone={tone.split(' ').join(',')} /></div>}

      <AnimatePresence mode="wait">
        <motion.div
          key={key}
          className="relative z-10 w-full h-full min-h-0 flex items-center justify-center p-3 sm:p-6"
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.98 }}
          transition={reduce
            ? { duration: 0.15 }
            : { type: 'spring', stiffness: 140, damping: 22, mass: 0.7 }}
          style={{
            transform: reduce
              ? undefined
              : `translate3d(${parallax.x * 12}px, ${parallax.y * 12}px, 0)`,
          }}
        >
          {media ? (
            <div className={mediaShellClass} data-media-shape={shape}>
              {media.type === 'image' && !imageFailed && (
                <motion.img
                  key={media.url}
                  data-capture-media="1"
                  src={imageSrc ?? media.url}
                  alt={media.display_name || ''}
                  referrerPolicy="no-referrer"
                  onLoad={handleImageLoad}
                  onError={() => {
                    if (!imageRetried) {
                      setImageRetried(true);
                      setImageSrc(`${media.url}${media.url.includes('?') ? '&' : '?'}inkd_retry=${Date.now()}`);
                    } else setImageFailed(true);
                  }}

                  className={imageClass}
                  style={{ imageRendering: 'auto' }}
                  initial={kenBurns ? { scale: 1.0, x: 0, y: 0 } : false}
                  animate={kenBurns ? { scale: shape === 'portrait' ? 1.028 : 1.045, x: shape === 'portrait' ? 4 : 8, y: -6 } : {}}
                  transition={kenBurns ? { duration: 16, ease: 'linear' } : undefined}
                />
              )}
              {media.type === 'video' && (
                renderVideo
                  ? renderVideo(media)
                  : <video data-capture-media="1" src={media.url} controls autoPlay className="max-w-full max-h-full object-contain rounded-xl shadow-2xl ring-1 ring-white/10" />
              )}
              {media.type === 'document' && (
                <div className="flex flex-col items-center gap-4 px-8 py-12 rounded-2xl bg-black/50 backdrop-blur-xl border border-white/10 shadow-2xl">
                  <FileText className="h-20 w-20 text-white/70" />
                  <p className="text-lg font-medium text-white/90">{media.display_name}</p>
                  <p className="text-sm text-white/50">PDF Document</p>
                </div>
              )}
            </div>
          ) : emptyContent ? (
            <div className="w-full h-full flex items-center justify-center">{emptyContent}</div>
          ) : null}
        </motion.div>
      </AnimatePresence>

      {caption && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 max-w-[90%]">
          <div className="px-4 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/10 text-white/90 text-sm shadow-lg truncate">
            {caption}
          </div>
        </div>
      )}

      {(subtitle || kicker || showWaveform) && (
        <div className="absolute inset-x-0 bottom-6 z-30 px-4 sm:px-10 pointer-events-none">
          <div className="mx-auto max-w-4xl rounded-2xl border border-white/10 bg-black/48 p-4 shadow-2xl backdrop-blur-xl">
            <div className="flex items-start gap-4">
              {showWaveform && <div className="hidden sm:block w-28 pt-1"><Waveform active={!!subtitle} /></div>}
              <div className="min-w-0 flex-1">
                {kicker && <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/55">{kicker}</p>}
                {subtitle && (
                  <p className="text-lg font-medium leading-snug text-white sm:text-2xl">
                    {subtitle.split(/\s+/).map((word, i) => (
                      <motion.span
                        key={`${word}-${i}`}
                        className="inline-block pr-1.5"
                        initial={reduce ? false : { y: 8, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        transition={{ delay: reduce ? 0 : Math.min(i * 0.018, 0.36), duration: 0.22 }}
                      >
                        {word}
                      </motion.span>
                    ))}
                  </p>
                )}
              </div>
            </div>
            <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/12">
              <motion.div
                className="h-full rounded-full bg-primary"
                animate={{ width: `${Math.max(3, progress * 100)}%` }}
                transition={{ duration: 0.35 }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}