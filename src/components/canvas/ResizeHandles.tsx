import { useCallback } from 'react';
import { RotateCw } from 'lucide-react';

export type ResizeDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface Props {
  /** Multiplier from screen pixels to world units (typically 1 / view.scale). */
  worldPerScreen: number;
  /** Current world-space rect. */
  x: number; y: number; width: number; height: number;
  minWidth?: number; minHeight?: number;
  onResize: (next: { x: number; y: number; width: number; height: number }) => void;
  /** Called when the resize gesture ends so callers can persist. */
  onCommit?: (final: { x: number; y: number; width: number; height: number }) => void;
  /** Hide handles until selected. */
  visible?: boolean;
  /** Current rotation in degrees. If provided along with onRotate, a compass handle is shown above the frame. */
  rotation?: number;
  onRotate?: (deg: number) => void;
  onRotateCommit?: (deg: number) => void;
}

const CORNERS: { dir: ResizeDir; className: string; cursor: string }[] = [
  { dir: 'nw', className: '-top-1.5 -left-1.5', cursor: 'nwse-resize' },
  { dir: 'n',  className: '-top-1.5 left-1/2 -translate-x-1/2', cursor: 'ns-resize' },
  { dir: 'ne', className: '-top-1.5 -right-1.5', cursor: 'nesw-resize' },
  { dir: 'e',  className: 'top-1/2 -right-1.5 -translate-y-1/2', cursor: 'ew-resize' },
  { dir: 'se', className: '-bottom-1.5 -right-1.5', cursor: 'nwse-resize' },
  { dir: 's',  className: '-bottom-1.5 left-1/2 -translate-x-1/2', cursor: 'ns-resize' },
  { dir: 'sw', className: '-bottom-1.5 -left-1.5', cursor: 'nesw-resize' },
  { dir: 'w',  className: 'top-1/2 -left-1.5 -translate-y-1/2', cursor: 'ew-resize' },
];

/**
 * 8-way resize handles rendered *inside* an already-positioned parent
 * container. The parent must be `position: relative` (or absolute).
 * `worldPerScreen` converts pointer deltas back into world units so the
 * handles behave correctly under zoom.
 */
export function ResizeHandles({ worldPerScreen, x, y, width, height, minWidth = 200, minHeight = 120, onResize, onCommit, visible = true, rotation, onRotate, onRotateCommit }: Props) {
  const start = useCallback((e: React.PointerEvent, dir: ResizeDir) => {
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { x, y, width, height };
    let latest = { ...orig };
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) * worldPerScreen;
      const dy = (ev.clientY - startY) * worldPerScreen;
      let nx = orig.x, ny = orig.y, nw = orig.width, nh = orig.height;
      if (dir.includes('e')) nw = Math.max(minWidth, orig.width + dx);
      if (dir.includes('s')) nh = Math.max(minHeight, orig.height + dy);
      if (dir.includes('w')) {
        const clampedDx = Math.min(dx, orig.width - minWidth);
        nx = orig.x + clampedDx;
        nw = orig.width - clampedDx;
      }
      if (dir.includes('n')) {
        const clampedDy = Math.min(dy, orig.height - minHeight);
        ny = orig.y + clampedDy;
        nh = orig.height - clampedDy;
      }
      if (ev.shiftKey) {
        // Keep aspect ratio
        const ratio = orig.width / orig.height;
        if (Math.abs(nw - orig.width) > Math.abs(nh - orig.height)) nh = nw / ratio;
        else nw = nh * ratio;
        if (dir.includes('w')) nx = orig.x + orig.width - nw;
        if (dir.includes('n')) ny = orig.y + orig.height - nh;
      }
      latest = { x: nx, y: ny, width: nw, height: nh };
      onResize(latest);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      onCommit?.(latest);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }, [worldPerScreen, x, y, width, height, minWidth, minHeight, onResize, onCommit]);

  const startRotate = useCallback((e: React.PointerEvent) => {
    if (!onRotate) return;
    e.stopPropagation();
    e.preventDefault();
    // Compute the frame center in screen space from the handle's grandparent.
    const handle = e.currentTarget as HTMLElement;
    const frameEl = handle.parentElement as HTMLElement | null;
    if (!frameEl) return;
    const rect = frameEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const startAngle = Math.atan2(e.clientY - cy, e.clientX - cx) * (180 / Math.PI);
    const orig = rotation ?? 0;
    let latest = orig;
    const move = (ev: PointerEvent) => {
      const a = Math.atan2(ev.clientY - cy, ev.clientX - cx) * (180 / Math.PI);
      let next = orig + (a - startAngle);
      if (ev.shiftKey) next = Math.round(next / 15) * 15;
      // Normalize to [-180, 180]
      next = ((next + 540) % 360) - 180;
      latest = next;
      onRotate(next);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      onRotateCommit?.(latest);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }, [rotation, onRotate, onRotateCommit]);

  if (!visible) return null;
  return (
    <>
      {CORNERS.map((c) => (
        <div
          key={c.dir}
          onPointerDown={(e) => start(e, c.dir)}
          className={`absolute ${c.className} w-3 h-3 rounded-sm bg-primary ring-2 ring-background shadow-md z-30`}
          style={{ cursor: c.cursor, touchAction: 'none' }}
        />
      ))}
      {onRotate && (
        <div
          onPointerDown={startRotate}
          className="absolute left-1/2 -top-8 -translate-x-1/2 w-6 h-6 rounded-full bg-primary text-primary-foreground ring-2 ring-background shadow-md z-30 flex items-center justify-center"
          style={{ cursor: 'grab', touchAction: 'none' }}
          title="Drag to rotate (hold Shift to snap 15°)"
        >
          <RotateCw className="h-3 w-3" />
        </div>
      )}
    </>
  );
}