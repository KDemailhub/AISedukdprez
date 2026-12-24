import { motion, useReducedMotion } from 'framer-motion';
import { useMemo } from 'react';

/**
 * Ambient bokeh light motes — floats a small set of soft, blurred dots
 * across the stage using `mix-blend-plus-lighter` for a cinematic sheen.
 * Deterministic per-mount (seeded by index), respects `prefers-reduced-motion`.
 *
 * Cheap: 12 divs, CSS transforms only, no per-frame React state.
 */
export function BokehMotes({ count = 12, tone = '255,255,255' }: { count?: number; tone?: string }) {
  const reduce = useReducedMotion();
  const motes = useMemo(() => Array.from({ length: count }, (_, i) => {
    // deterministic pseudo-random from index so the pattern is stable
    const r = (n: number) => ((Math.sin(i * 9973.13 + n) + 1) / 2);
    return {
      size: 60 + r(1) * 180,
      x: r(2) * 100,
      y: r(3) * 100,
      dx: -14 + r(4) * 28,
      dy: -12 + r(5) * 24,
      duration: 9 + r(6) * 8,
      delay: r(7) * -12,
      opacity: 0.06 + r(8) * 0.14,
    };
  }), [count]);

  if (reduce) return null;

  return (
    <div aria-hidden className="absolute inset-0 pointer-events-none overflow-hidden" style={{ mixBlendMode: 'plus-lighter' }}>
      {motes.map((m, i) => (
        <motion.div
          key={i}
          className="absolute rounded-full"
          style={{
            left: `${m.x}%`,
            top: `${m.y}%`,
            width: m.size,
            height: m.size,
            background: `radial-gradient(circle, rgba(${tone},${m.opacity}) 0%, rgba(${tone},0) 70%)`,
            filter: 'blur(6px)',
            willChange: 'transform',
          }}
          initial={{ x: 0, y: 0 }}
          animate={{ x: [0, m.dx, 0], y: [0, m.dy, 0] }}
          transition={{ duration: m.duration, repeat: Infinity, ease: 'easeInOut', delay: m.delay }}
        />
      ))}
    </div>
  );
}