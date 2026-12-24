import { useEffect, useMemo, useRef } from 'react';
import inkdLogo from '@/assets/inkd-logo.png.asset.json';
import type { WatermarkSettings } from '@/hooks/useWatermarkSettings';

interface Props {
  settings: WatermarkSettings;
  /** Optional viewer email to render for forensic traceability. */
  viewerLabel?: string;
}

/**
 * Fullscreen, non-interactive overlay that drifts one or two inKD marks
 * across the podcast viewport. When `mark_count === 2`, the second mark is
 * offset by half-period and mirrored to cover the opposite half of the
 * frame — together they make single-region screen-crops useless.
 */
export function RoamingWatermark({ settings, viewerLabel }: Props) {
  const count = settings.mark_count === 2 ? 2 : 1;
  const marks = useMemo(() => Array.from({ length: count }, (_, i) => i), [count]);
  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden z-40 select-none"
      aria-hidden
    >
      {marks.map((i) => (
        <SingleMark
          key={i}
          index={i}
          total={count}
          settings={settings}
          viewerLabel={viewerLabel}
        />
      ))}
    </div>
  );
}

function SingleMark({ index, total, settings, viewerLabel }: Props & { index: number; total: number }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const raf = useRef<number | null>(null);

  useEffect(() => {
    let mounted = true;
    const el = ref.current;
    if (!el) return;
    const parent = el.parentElement;
    if (!parent) return;

    // Seed per-mark so the two marks follow independent, anti-correlated paths.
    let seed = (Date.now() % 100000) + Math.floor(Math.random() * 1000) + index * 7919;
    const rand = () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };

    // Bias mark 0 to top-right and mark 1 to middle-left so neither collides
    // with the podcast transport caption at the bottom or mode chip top-left.
    const bias = total === 2
      ? (index === 0 ? { ox: 0.45, oy: 0.05 } : { ox: 0.05, oy: 0.35 })
      : { ox: 0.3, oy: 0.15 };
    const b = (v: number, o: number) => (v * 0.5) + o;
    let target = { x: b(rand(), bias.ox), y: b(rand(), bias.oy) };
    let pos = { x: b(rand(), bias.ox), y: b(rand(), bias.oy) };
    let rot = 0;
    let lastRetarget = total === 2 && index === 1 ? -2500 : 0; // phase offset

    const step = (t: number) => {
      if (!mounted) return;
      const speed = Math.max(0.02, settings.speed_pct / 100) * 0.006; // pct per ms baseline
      const bounds = parent.getBoundingClientRect();
      const size = (settings.size_pct / 100) * Math.min(bounds.width, bounds.height);

      // Retarget interval depends on pattern.
      const retargetEvery =
        settings.pattern === 'random-jump' ? 1400 :
        settings.pattern === 'bounce' ? 3200 :
        settings.pattern === 'orbit' ? 8000 : 5000;

      if (t - lastRetarget > retargetEvery) {
        if (settings.pattern === 'orbit') {
          const angle = (t / 6000) * Math.PI * 2 + (index * Math.PI); // opposite side
          target = { x: 0.5 + Math.cos(angle) * 0.35, y: 0.5 + Math.sin(angle) * 0.35 };
        } else if (settings.pattern === 'random-jump') {
          pos = { x: b(rand(), bias.ox), y: b(rand(), bias.oy) };
          target = { x: b(rand(), bias.ox), y: b(rand(), bias.oy) };
        } else {
          target = { x: b(rand(), bias.ox), y: b(rand(), bias.oy) };
        }
        lastRetarget = t;
      }

      // Ease toward target
      pos.x += (target.x - pos.x) * speed;
      pos.y += (target.y - pos.y) * speed;
      rot = Math.sin(t / 3000) * (settings.pattern === 'bounce' ? 8 : 3);

      const px = pos.x * (bounds.width - size);
      const py = pos.y * (bounds.height - size);
      el.style.transform = `translate(${px}px, ${py}px) rotate(${rot}deg)`;
      el.style.width = `${size}px`;

      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => {
      mounted = false;
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, [settings.speed_pct, settings.size_pct, settings.pattern, index, total]);

  return (
    <div
        ref={ref}
        className="absolute top-0 left-0 flex flex-col items-center gap-1"
        style={{
          opacity: settings.opacity,
          filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.4))',
          willChange: 'transform',
        }}
      >
        <img
          src={settings.logo_url || inkdLogo.url}
          alt=""
          draggable={false}
          className="w-full h-auto"
          onContextMenu={(e) => e.preventDefault()}
        />
        {(settings.caption_text || viewerLabel) && (
          <div className="text-[10px] leading-tight text-white/80 text-center whitespace-nowrap">
            {settings.caption_text}
            {viewerLabel && <div className="text-[9px] opacity-80">{viewerLabel}</div>}
          </div>
        )}
      </div>
  );
}