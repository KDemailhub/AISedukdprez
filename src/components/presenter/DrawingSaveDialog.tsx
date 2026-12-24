import { useEffect, useRef, useState } from 'react';
import { Check, Download, Film, Image as ImageIcon, Save, Sparkles } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { DrawingFormat, ReplaySpeed } from '@/lib/drawing/exportDrawing';
import { renderStrokes, totalUnits, type Origin, type Stroke } from '@/lib/drawing/strokes';

export interface DrawingExportChoice {
  /** One or more formats — every selected format is produced in one go. */
  formats: DrawingFormat[];
  speed: ReplaySpeed;
  includeBackground: boolean;
  /** Replay GIFs only: capture a moving slide instead of one frozen still. */
  animateBackground: boolean;
  filename: string;
  /** Save to the media library, the device, or both. */
  destinations: Array<'library' | 'download'>;
}

interface DrawingSaveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Library saving is only offered where a media library is reachable. */
  canSaveToLibrary?: boolean;
  busy?: boolean;
  strokes: Stroke[];
  width: number;
  height: number;
  /** Top-left of the recording frame; strokes are stored slide-anchored. */
  origin?: Origin;
  defaultName?: string;
  /** The very same capture the export uses, so the preview cannot lie. */
  getBackground?: () => Promise<{ canvas: HTMLCanvasElement | null; unavailableImages: number; failure?: string }>;

  /** False when the working canvas is deliberately opaque (black / white). */
  backgroundAvailable?: boolean;
  /** Colour painted around the captured slide. */
  fallbackColor?: string;
  onExport: (choice: DrawingExportChoice) => void;
}

const FORMATS: Array<{ id: DrawingFormat; label: string; hint: string; icon: typeof ImageIcon }> = [
  { id: 'png', label: 'Image (PNG)', hint: 'Crisp still frame', icon: ImageIcon },
  { id: 'gif', label: 'GIF (still)', hint: 'Single-frame GIF', icon: Film },
  { id: 'gif-animated', label: 'GIF (replay)', hint: 'Draws itself, time-lapse', icon: Sparkles },
];

/** Plain-language reasons a capture is unavailable — never a silent guess. */
const CAPTURE_FAILURES: Record<string, string> = {
  'no-target': 'This view has no slide area to photograph',
  'too-small': 'The slide area is too small to photograph',
  hidden: 'The slide is hidden right now, so it cannot be photographed',
  'crop-outside-surface': 'The recording area is off the slide, so there is nothing to photograph',
  'render-failed': 'The slide could not be photographed',
};


export function DrawingSaveDialog({
  open,
  onOpenChange,
  canSaveToLibrary = false,
  busy = false,
  strokes,
  width,
  height,
  origin = { x: 0, y: 0 },
  defaultName,
  getBackground,
  backgroundAvailable = true,
  fallbackColor = '#ffffff',
  onExport,
}: DrawingSaveDialogProps) {
  const [formats, setFormats] = useState<DrawingFormat[]>(['png']);
  const [speed, setSpeed] = useState<ReplaySpeed>('normal');
  const [includeBackground, setIncludeBackground] = useState(true);
  // Off by default on purpose — it is slower and makes a noticeably bigger file.
  const [animateBackground, setAnimateBackground] = useState(false);
  const [filename, setFilename] = useState(defaultName || `drawing-${Date.now()}`);
  const [destinations, setDestinations] = useState<Array<'library' | 'download'>>(
    canSaveToLibrary ? ['library'] : ['download'],
  );
  const previewRef = useRef<HTMLCanvasElement>(null);
  // The real slide capture, shown in the preview exactly as it will be saved.
  const [shot, setShot] = useState<{ canvas: HTMLCanvasElement | null; unavailableImages: number; failure?: string } | null>(null);
  const [shooting, setShooting] = useState(false);

  useEffect(() => {
    if (open) setFilename(defaultName || `drawing-${Date.now()}`);
  }, [open, defaultName]);

  useEffect(() => {
    if (!open) { setShot(null); return; }
    if (!includeBackground || !backgroundAvailable || !getBackground) { setShot(null); return; }
    let cancelled = false;
    setShooting(true);
    void getBackground()
      .then((r) => { if (!cancelled) setShot(r); })
      .catch(() => { if (!cancelled) setShot({ canvas: null, unavailableImages: 0 }); })
      .finally(() => { if (!cancelled) setShooting(false); });
    return () => { cancelled = true; };
  }, [open, includeBackground, backgroundAvailable, getBackground]);

  const toggleFormat = (id: DrawingFormat) =>
    setFormats((prev) => (prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id]));

  const animated = formats.includes('gif-animated');

  // Small looping preview of the replay so the choice is obvious.
  useEffect(() => {
    if (!open) return;
    const canvas = previewRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const scale = canvas.width / Math.max(1, width);
    const units = totalUnits(strokes);
    let raf = 0;
    let start = performance.now();
    const duration = animated ? Math.max(1200, units * (speed === 'slow' ? 60 : speed === 'fast' ? 20 : 36)) : 0;
    const bg = shot?.canvas ?? null;

    const paint = (now: number) => {
      const t = animated ? Math.min(1, (now - start) / duration) : 1;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = includeBackground && backgroundAvailable ? fallbackColor : '#0b0d18';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (bg) {
        try { ctx.drawImage(bg, 0, 0, canvas.width, canvas.height); } catch { /* keep the flat fill */ }
      }
      renderStrokes(ctx, strokes, units * t, scale, origin);
      if (animated) {
        if (t >= 1 && now - start > duration + 900) start = now;
        raf = requestAnimationFrame(paint);
      }
    };
    raf = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(raf);
  }, [open, animated, speed, strokes, width, origin.x, origin.y, shot, includeBackground, backgroundAvailable, fallbackColor]);

  const submit = () => {
    if (!formats.length || !destinations.length) return;
    onExport({
      formats,
      speed,
      includeBackground,
      animateBackground: animateBackground && animated && includeBackground && backgroundAvailable,
      filename: filename.trim() || `drawing-${Date.now()}`,
      destinations,
    });
  };

  const previewH = Math.round((240 * height) / Math.max(1, width));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Sits above the drawing overlay (z-10020) so it is always clickable. */}
      <DialogContent className="max-w-md z-[10060]" data-presenter-chrome="1">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Save className="h-5 w-5 text-primary" />
            Save drawing
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <p className="text-xs text-muted-foreground mb-1.5">
              Pick one or more formats — each selected format is saved.
            </p>
            <div className="grid grid-cols-3 gap-2">
              {FORMATS.map(({ id, label, hint, icon: Icon }) => {
                const on = formats.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => toggleFormat(id)}
                    aria-pressed={on}
                    className={cn(
                      'relative rounded-lg border p-2 text-left transition-colors',
                      on ? 'border-primary bg-primary/10' : 'border-border/60 hover:bg-muted/60',
                    )}
                  >
                    {on && (
                      <Check className="absolute right-1 top-1 h-3.5 w-3.5 text-primary" />
                    )}
                    <Icon className="h-4 w-4 text-primary mb-1" />
                    <span className="block text-xs font-medium leading-tight">{label}</span>
                    <span className="block text-[10px] leading-tight text-muted-foreground">{hint}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {animated && (
            <div>
              <label className="text-xs font-medium mb-1.5 block text-muted-foreground">Replay speed</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['slow', 'normal', 'fast'] as ReplaySpeed[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    className={cn(
                      'rounded-md border px-2 py-1.5 text-xs capitalize transition-colors',
                      speed === s ? 'border-primary bg-primary/10' : 'border-border/60 hover:bg-muted/60',
                    )}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-lg border border-border/60 bg-muted/30 p-2 flex flex-col items-center gap-1.5">
            <canvas
              ref={previewRef}
              width={240}
              height={Math.max(60, previewH)}
              className="rounded bg-[#0b0d18] max-w-full"
            />
            <p className="text-[10px] text-muted-foreground text-center">
              {shooting
                ? 'Preparing the picture behind your marks…'
                : includeBackground && backgroundAvailable && !shot?.canvas
                  ? shot?.failure
                    ? `${CAPTURE_FAILURES[shot.failure] ?? 'The slide could not be photographed'} — only your marks will be saved.`
                    : 'The slide could not be photographed — only your marks will be saved.'
                  : shot?.unavailableImages
                    ? `${shot.unavailableImages} picture${shot.unavailableImages > 1 ? 's' : ''} on this slide could not be included.`
                    : 'This is exactly what will be saved.'}
            </p>

          </div>


          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={includeBackground}
              onChange={(e) => setIncludeBackground(e.target.checked)}
              className="h-4 w-4 accent-[hsl(var(--primary))]"
            />
            Include the slide behind the strokes
          </label>

          {animated && includeBackground && backgroundAvailable && (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={animateBackground}
                onChange={(e) => setAnimateBackground(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
              />
              <span>
                Let the slide move in the replay
                <span className="block text-[10px] text-muted-foreground">
                  Takes a few seconds longer and makes a file roughly 2-4x bigger. Leave off for a still slide.
                </span>
              </span>
            </label>
          )}

          <div>
            <label className="text-xs font-medium mb-1.5 block text-muted-foreground">File name</label>
            <input
              type="text"
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg bg-muted border border-border/50 focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>
          <div>
            <label className="text-xs font-medium mb-1.5 block text-muted-foreground">Save to</label>
            <div className="space-y-1.5">
              {([
                { id: 'library' as const, label: 'Media library', icon: Save, disabled: !canSaveToLibrary },
                { id: 'download' as const, label: 'This device', icon: Download, disabled: false },
              ]).map(({ id, label, icon: Icon, disabled }) => (
                <label
                  key={id}
                  title={disabled ? 'Not available here — sign in online to save to the library' : undefined}
                  className={cn(
                    'flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors',
                    disabled
                      ? 'border-border/40 opacity-50 cursor-not-allowed'
                      : destinations.includes(id)
                        ? 'border-primary bg-primary/10 cursor-pointer'
                        : 'border-border/60 hover:bg-muted/60 cursor-pointer',
                  )}
                >
                  <input
                    type="checkbox"
                    disabled={disabled}
                    checked={!disabled && destinations.includes(id)}
                    onChange={() =>
                      setDestinations((prev) =>
                        prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id],
                      )
                    }
                    className="h-4 w-4 accent-[hsl(var(--primary))]"
                  />
                  <Icon className="h-4 w-4 text-primary" />
                  {label}
                  {disabled && <span className="ml-auto text-[10px] text-muted-foreground">unavailable</span>}
                </label>
              ))}
            </div>

          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm rounded-lg border border-border/60 hover:bg-muted transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={busy || !formats.length || !destinations.length}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm disabled:opacity-50"
          >
            {busy ? (
              <span className="h-4 w-4 rounded-full border-2 border-current border-t-transparent animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Save{formats.length > 1 ? ` (${formats.length})` : ''}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
