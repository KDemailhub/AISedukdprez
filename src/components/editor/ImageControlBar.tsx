/**
 * ImageControlBar — floating controls shown when an image (or GIF) inside the
 * rich-text editor is selected. Purely presentational: every action is handed
 * back to the editor which mutates the DOM node.
 */
import { useEffect, useState } from 'react';
import {
  AlignLeft, AlignCenter, AlignRight, Trash2,
  ChevronUp, ChevronDown, Type as TypeIcon,
} from 'lucide-react';

export type ImageAction =
  | { kind: 'size'; value: number }
  | { kind: 'align'; value: 'left' | 'center' | 'right' }
  | { kind: 'float'; value: 'left' | 'right' | 'none' }
  | { kind: 'z'; value: 1 | -1 }
  | { kind: 'alt'; value: string }
  | { kind: 'delete' };

interface Props {
  /** Position (relative to the editor container) of the selected image. */
  top: number;
  left: number;
  alt: string;
  onAction: (action: ImageAction) => void;
}

const SIZES: Array<{ label: string; value: number }> = [
  { label: 'S', value: 25 },
  { label: 'M', value: 50 },
  { label: 'L', value: 75 },
  { label: 'Full', value: 100 },
];

export function ImageControlBar({ top, left, alt, onAction }: Props) {
  const [altOpen, setAltOpen] = useState(false);
  const [altValue, setAltValue] = useState(alt);

  useEffect(() => { setAltValue(alt); }, [alt]);

  const btn =
    'px-1.5 py-1 rounded hover:bg-muted text-xs inline-flex items-center gap-1 transition-colors';

  return (
    <div
      className="absolute z-30 flex flex-col gap-1"
      style={{ top: Math.max(0, top - 44), left }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="flex items-center gap-0.5 rounded-lg border border-border bg-popover/95 backdrop-blur px-1 py-1 shadow-lg">
        {SIZES.map((s) => (
          <button
            key={s.value}
            type="button"
            className={btn}
            title={`Width ${s.value}%`}
            onClick={() => onAction({ kind: 'size', value: s.value })}
          >
            {s.label}
          </button>
        ))}
        <span className="mx-0.5 h-4 w-px bg-border" />
        <button type="button" className={btn} title="Align left" onClick={() => onAction({ kind: 'align', value: 'left' })}>
          <AlignLeft className="h-3.5 w-3.5" />
        </button>
        <button type="button" className={btn} title="Center" onClick={() => onAction({ kind: 'align', value: 'center' })}>
          <AlignCenter className="h-3.5 w-3.5" />
        </button>
        <button type="button" className={btn} title="Align right" onClick={() => onAction({ kind: 'align', value: 'right' })}>
          <AlignRight className="h-3.5 w-3.5" />
        </button>
        <span className="mx-0.5 h-4 w-px bg-border" />
        <button type="button" className={btn} title="Wrap text on the right" onClick={() => onAction({ kind: 'float', value: 'left' })}>
          Wrap L
        </button>
        <button type="button" className={btn} title="Wrap text on the left" onClick={() => onAction({ kind: 'float', value: 'right' })}>
          Wrap R
        </button>
        <button type="button" className={btn} title="No wrap" onClick={() => onAction({ kind: 'float', value: 'none' })}>
          No wrap
        </button>
        <span className="mx-0.5 h-4 w-px bg-border" />
        <button type="button" className={btn} title="Bring forward" onClick={() => onAction({ kind: 'z', value: 1 })}>
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
        <button type="button" className={btn} title="Send backward" onClick={() => onAction({ kind: 'z', value: -1 })}>
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
        <span className="mx-0.5 h-4 w-px bg-border" />
        <button type="button" className={btn} title="Alt text" onClick={() => setAltOpen((o) => !o)}>
          <TypeIcon className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          className={`${btn} text-destructive`}
          title="Remove image"
          onClick={() => onAction({ kind: 'delete' })}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {altOpen && (
        <div className="flex items-center gap-1 rounded-lg border border-border bg-popover/95 backdrop-blur px-2 py-1 shadow-lg">
          <input
            value={altValue}
            onChange={(e) => setAltValue(e.target.value)}
            onMouseDown={(e) => e.stopPropagation()}
            placeholder="Describe this image"
            className="h-7 w-56 rounded bg-background px-2 text-xs border border-border/60 focus:outline-none"
          />
          <button
            type="button"
            className={btn}
            onClick={() => { onAction({ kind: 'alt', value: altValue }); setAltOpen(false); }}
          >
            Save
          </button>
        </div>
      )}
    </div>
  );
}
