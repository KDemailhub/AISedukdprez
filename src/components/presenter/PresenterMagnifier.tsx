import { useEffect, useRef, useState } from 'react';
import { captureBackgroundDetailed } from '@/lib/drawing/exportDrawing';
import { resolveCaptureSurface } from '@/lib/drawing/captureSurface';

/** A local still of the visible surface: no uploads, writes or audio changes. */
export function PresenterMagnifier({ pos }: { pos: { x: number; y: number } }) {
  const lensRef = useRef<HTMLCanvasElement>(null);
  const [snapshot, setSnapshot] = useState<{ canvas: HTMLCanvasElement; rect: DOMRect } | null>(null);
  const [notice, setNotice] = useState('Preparing magnifier…');
  useEffect(() => {
    let disposed = false, version = 0;
    let timer: ReturnType<typeof setTimeout>;
    let target: HTMLElement | null = null;
    const capture = async () => {
      const mine = ++version;
      setSnapshot(null);
      setNotice('Preparing magnifier…');
      const surface = resolveCaptureSurface().surface;
      if (!surface) { setNotice('Open a slide or image to magnify.'); return; }
      try {
        const result = await captureBackgroundDetailed(surface.rect);
        if (disposed || mine !== version) return;
        if (!result.canvas || result.unavailableImages) { setNotice('This view cannot be magnified completely. Try enlarging its image.'); return; }
        setSnapshot({ canvas: result.canvas, rect: surface.element.getBoundingClientRect() });
        setNotice('');
      } catch { if (!disposed && mine === version) setNotice('Magnifier unavailable for this view. Try enlarging its image.'); }
    };
    const schedule = () => { ++version; setSnapshot(null); clearTimeout(timer); timer = setTimeout(capture, 220); };
    const observer = new MutationObserver(schedule);
    const resize = new ResizeObserver(schedule);
    const bind = () => {
      const next = resolveCaptureSurface().surface?.element || null;
      if (next === target) return;
      target = next; observer.disconnect(); resize.disconnect();
      if (target) { observer.observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'style'] }); resize.observe(target); }
      schedule();
    };
    // Rebind when a slide/enlarged-image surface is replaced, ignoring our own lens.
    const tree = new MutationObserver(bind);
    tree.observe(document.body, { childList: true, subtree: true });
    bind();
    window.addEventListener('resize', schedule);
    return () => { disposed = true; ++version; clearTimeout(timer); observer.disconnect(); tree.disconnect(); resize.disconnect(); window.removeEventListener('resize', schedule); };
  }, []);
  useEffect(() => {
    const canvas = lensRef.current;
    if (!canvas || !snapshot) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { rect, canvas: source } = snapshot;
    ctx.clearRect(0, 0, 240, 240);
    const sx = (pos.x - rect.left) * source.width / rect.width;
    const sy = (pos.y - rect.top) * source.height / rect.height;
    const sw = 120 * source.width / rect.width;
    const sh = 120 * source.height / rect.height;
    ctx.drawImage(source, sx - sw / 2, sy - sh / 2, sw, sh, 0, 0, 240, 240);
  }, [snapshot, pos]);
  return <>
    {notice && <div role="status" className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[10040] rounded-xl bg-background text-foreground border border-border px-4 py-2 text-sm">{notice}</div>}
    {snapshot && <canvas ref={lensRef} width={240} height={240} aria-label="Magnified slide detail" className="fixed z-[10040] pointer-events-none rounded-full border-4 border-white bg-black shadow-2xl" style={{ width: 240, height: 240, left: pos.x - 120, top: pos.y - 120 }} />}
  </>;
}
