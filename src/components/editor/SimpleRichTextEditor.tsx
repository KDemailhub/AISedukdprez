import { useRef, useEffect, useCallback, useState } from 'react';
import {
  Bold, Italic, Underline,
  AlignLeft, AlignCenter, AlignRight, RemoveFormatting,
  Type, Highlighter, Palette, List, ListOrdered, Quote,
  Image as ImageIcon, Loader2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { sanitizeHtml } from '@/lib/sanitizeHtml';
import { useMediaHtml } from '@/hooks/useSignedMediaUrl';
import { canonicalizeHtmlMedia } from '@/lib/mediaUrl';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ImageControlBar, ImageAction } from './ImageControlBar';

interface SimpleRichTextEditorProps {
  content: string;
  onChange: (html: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  /** Uploads a pasted/dropped/picked image or GIF and resolves to a public URL. */
  onUploadImage?: (file: File) => Promise<string | null>;
  /** Opens the media library picker and resolves to a picked image, if any. */
  onPickFromLibrary?: () => Promise<{ url: string; alt?: string } | null>;
}

const FONT_COLORS = [
  '#000000', '#434343', '#666666', '#999999', '#CCCCCC', '#FFFFFF',
  '#FF0000', '#FF6600', '#FFCC00', '#33CC33', '#3399FF', '#9933FF',
  '#FF3366', '#FF9966', '#FFFF66', '#66FF66', '#66CCFF', '#CC66FF',
  '#990000', '#996600', '#999900', '#009900', '#003399', '#660099',
];

const HIGHLIGHT_COLORS = [
  '#FFFF00', '#00FF00', '#00FFFF', '#FF00FF', '#FF0000', '#0000FF',
  '#FFFFCC', '#CCFFCC', '#CCFFFF', '#FFCCFF', '#FFCCCC', '#CCCCFF',
];

const FONT_SIZES = [
  { label: 'Small', value: '2' },
  { label: 'Normal', value: '3' },
  { label: 'Medium', value: '4' },
  { label: 'Large', value: '5' },
  { label: 'X-Large', value: '6' },
  { label: 'Huge', value: '7' },
];

// Default font size for new content (Medium = 4)
const DEFAULT_FONT_SIZE = '4';

/** Keep bold/italic/lists/colour, drop Word/Docs class & layout noise. */
function cleanPastedHtml(html: string): string {
  const doc = new DOMParser().parseFromString(sanitizeHtml(html), 'text/html');
  doc.body.querySelectorAll<HTMLElement>('*').forEach((el) => {
    el.removeAttribute('class');
    const keep: string[] = [];
    const style = el.getAttribute('style') || '';
    style.split(';').forEach((decl) => {
      const [propRaw, ...rest] = decl.split(':');
      const prop = (propRaw || '').trim().toLowerCase();
      const value = rest.join(':').trim();
      if (!prop || !value) return;
      if ([
        'color', 'background-color', 'font-weight', 'font-style',
        'text-decoration', 'text-align', 'width', 'height',
      ].includes(prop)) {
        keep.push(`${prop}:${value}`);
      }
    });
    if (keep.length) el.setAttribute('style', keep.join(';'));
    else el.removeAttribute('style');
  });
  return doc.body.innerHTML;
}

export function SimpleRichTextEditor({
  content,
  onChange,
  placeholder = 'Start writing...',
  disabled = false,
  className,
  onUploadImage,
  onPickFromLibrary,
}: SimpleRichTextEditorProps) {
  // Pictures in the text are stored as stable addresses; the editor shows them
  // through short-lived viewing links so private files still display.
  const viewableContent = useMediaHtml(content);
  const editorRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const isInternalUpdate = useRef(false);
  const savedSelectionRef = useRef<Range | null>(null);
  const [fontColorOpen, setFontColorOpen] = useState(false);
  const [highlightOpen, setHighlightOpen] = useState(false);
  const [fontSizeOpen, setFontSizeOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const selectedWrapRef = useRef<HTMLElement | null>(null);
  const [selectedBox, setSelectedBox] = useState<{ top: number; left: number; alt: string } | null>(null);

  // Save selection before clicking toolbar
  const saveSelection = useCallback(() => {
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0) {
      savedSelectionRef.current = selection.getRangeAt(0).cloneRange();
    }
  }, []);

  // Restore selection before executing command
  const restoreSelection = useCallback(() => {
    if (savedSelectionRef.current) {
      const selection = window.getSelection();
      if (selection) {
        selection.removeAllRanges();
        selection.addRange(savedSelectionRef.current);
      }
    }
  }, []);

  // Initialize content with default font size
  useEffect(() => {
    if (editorRef.current && !isInternalUpdate.current) {
      const sanitized = sanitizeHtml(viewableContent || '');
      if (editorRef.current.innerHTML !== sanitized) {
        editorRef.current.innerHTML = sanitized || '';
      }
      if (!sanitized) {
        document.execCommand('fontSize', false, DEFAULT_FONT_SIZE);
      }
    }
    isInternalUpdate.current = false;
  }, [viewableContent]);

  // Make every <img> in the editor freely resizable by wrapping it in a
  // span with CSS `resize: both`. The wrapper stores the current size so
  // pasted screenshots remain crisp and can be dragged from any corner.
  const wrapImagesForResize = useCallback(() => {
    const root = editorRef.current;
    if (!root) return;
    const imgs = Array.from(root.querySelectorAll('img'));
    imgs.forEach((img) => {
      const parent = img.parentElement;
      if (parent && parent.classList.contains('img-resize-wrap')) return;
      const wrap = document.createElement('span');
      wrap.className = 'img-resize-wrap';
      wrap.setAttribute('contenteditable', 'false');
      const initW = img.getAttribute('width') || `${img.naturalWidth || 320}px`;
      const initH = img.getAttribute('height') || 'auto';
      wrap.setAttribute(
        'style',
        `display:inline-block;overflow:hidden;resize:both;vertical-align:top;max-width:100%;width:${/px|%/.test(initW) ? initW : initW + 'px'};height:${initH === 'auto' ? 'auto' : (/px|%/.test(initH) ? initH : initH + 'px')};border:1px dashed transparent;`,
      );
      img.setAttribute('style', 'width:100%;height:100%;object-fit:contain;display:block;');
      img.removeAttribute('width');
      img.removeAttribute('height');
      parent?.insertBefore(wrap, img);
      wrap.appendChild(img);
    });
  }, []);

  useEffect(() => {
    wrapImagesForResize();
    const root = editorRef.current;
    if (!root) return;
    const obs = new MutationObserver(() => wrapImagesForResize());
    obs.observe(root, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, [wrapImagesForResize, content]);

  const handleInput = useCallback(() => {
    if (!editorRef.current) return;
    isInternalUpdate.current = true;
    // Store the stable address, never the temporary viewing link.
    const html = canonicalizeHtmlMedia(sanitizeHtml(editorRef.current.innerHTML));
    onChange(html);
  }, [onChange]);

  const execCommand = useCallback((command: string, value?: string) => {
    restoreSelection();
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    handleInput();
  }, [handleInput, restoreSelection]);

  /** Insert an <img> at the caret (or at the end when there is no caret). */
  const insertImage = useCallback((url: string, alt: string) => {
    const root = editorRef.current;
    if (!root) return;
    root.focus();
    restoreSelection();
    const ok = document.execCommand('insertHTML', false,
      `<img src="${url}" alt="${alt.replace(/"/g, '&quot;')}" width="480" />`);
    if (!ok) {
      root.insertAdjacentHTML('beforeend', `<img src="${url}" alt="${alt}" width="480" />`);
    }
    wrapImagesForResize();
    handleInput();
  }, [handleInput, restoreSelection, wrapImagesForResize]);

  const uploadAndInsert = useCallback(async (file: File) => {
    if (!onUploadImage) return;
    setUploading(true);
    try {
      const url = await onUploadImage(file);
      if (url) insertImage(url, file.name.replace(/\.[^.]+$/, ''));
    } finally {
      setUploading(false);
    }
  }, [insertImage, onUploadImage]);

  const handlePaste = useCallback((e: React.ClipboardEvent) => {
    if (disabled) return;
    const files = Array.from(e.clipboardData.files || []);
    const image = files.find((f) => f.type.startsWith('image/'));
    if (image && onUploadImage) {
      e.preventDefault();
      saveSelection();
      void uploadAndInsert(image);
      return;
    }
    const html = e.clipboardData.getData('text/html');
    if (html) {
      e.preventDefault();
      document.execCommand('insertHTML', false, cleanPastedHtml(html));
      handleInput();
    }
  }, [disabled, handleInput, onUploadImage, saveSelection, uploadAndInsert]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    if (disabled) return;
    const file = Array.from(e.dataTransfer.files || []).find((f) => f.type.startsWith('image/'));
    if (file && onUploadImage) {
      e.preventDefault();
      void uploadAndInsert(file);
    }
  }, [disabled, onUploadImage, uploadAndInsert]);

  /** Track the currently selected inline image and place the control bar. */
  const syncSelectedBox = useCallback(() => {
    const wrap = selectedWrapRef.current;
    const container = containerRef.current;
    if (!wrap || !container) { setSelectedBox(null); return; }
    const w = wrap.getBoundingClientRect();
    const c = container.getBoundingClientRect();
    setSelectedBox({
      top: w.top - c.top,
      left: Math.max(0, w.left - c.left),
      alt: wrap.querySelector('img')?.getAttribute('alt') || '',
    });
  }, []);

  const selectImage = useCallback((wrap: HTMLElement | null) => {
    if (selectedWrapRef.current && selectedWrapRef.current !== wrap) {
      selectedWrapRef.current.classList.remove('is-selected');
    }
    selectedWrapRef.current = wrap;
    if (wrap) {
      wrap.classList.add('is-selected');
      syncSelectedBox();
    } else {
      setSelectedBox(null);
    }
  }, [syncSelectedBox]);

  const handleEditorClick = useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const wrap = target.closest('.img-resize-wrap') as HTMLElement | null;
    selectImage(wrap);
  }, [selectImage]);

  // Reposition the control bar as the image is resized or the pane scrolls.
  useEffect(() => {
    if (!selectedBox) return;
    const onAny = () => syncSelectedBox();
    window.addEventListener('scroll', onAny, true);
    window.addEventListener('resize', onAny);
    const ro = new ResizeObserver(onAny);
    if (selectedWrapRef.current) ro.observe(selectedWrapRef.current);
    return () => {
      window.removeEventListener('scroll', onAny, true);
      window.removeEventListener('resize', onAny);
      ro.disconnect();
    };
  }, [selectedBox, syncSelectedBox]);

  const applyImageAction = useCallback((action: ImageAction) => {
    const wrap = selectedWrapRef.current;
    if (!wrap) return;
    const img = wrap.querySelector('img');
    switch (action.kind) {
      case 'size':
        wrap.style.width = `${action.value}%`;
        wrap.style.height = 'auto';
        break;
      case 'align':
        wrap.style.float = 'none';
        wrap.style.display = 'block';
        wrap.style.marginLeft = action.value === 'left' ? '0' : 'auto';
        wrap.style.marginRight = action.value === 'right' ? '0' : 'auto';
        break;
      case 'float':
        if (action.value === 'none') {
          wrap.style.float = 'none';
          wrap.style.margin = '0';
        } else {
          wrap.style.display = 'inline-block';
          wrap.style.float = action.value;
          wrap.style.margin = action.value === 'left' ? '0 12px 8px 0' : '0 0 8px 12px';
        }
        break;
      case 'z': {
        const current = parseInt(wrap.style.zIndex || '1', 10) || 1;
        wrap.style.position = 'relative';
        wrap.style.zIndex = String(Math.max(0, current + action.value));
        break;
      }
      case 'alt':
        img?.setAttribute('alt', action.value);
        break;
      case 'delete':
        wrap.remove();
        selectImage(null);
        break;
    }
    handleInput();
    syncSelectedBox();
  }, [handleInput, selectImage, syncSelectedBox]);

  // Nudge / remove the selected image with the keyboard.
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    const wrap = selectedWrapRef.current;
    if (!wrap) return;
    if (e.key === 'Escape') { selectImage(null); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      applyImageAction({ kind: 'delete' });
      return;
    }
    const step = e.shiftKey ? 10 : 1;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const cur = parseInt(wrap.style.marginLeft || '0', 10) || 0;
      wrap.style.marginLeft = `${cur + (e.key === 'ArrowRight' ? step : -step)}px`;
      handleInput();
      syncSelectedBox();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const cur = parseInt(wrap.style.marginTop || '0', 10) || 0;
      wrap.style.marginTop = `${cur + (e.key === 'ArrowDown' ? step : -step)}px`;
      handleInput();
      syncSelectedBox();
    }
  }, [applyImageAction, handleInput, selectImage, syncSelectedBox]);

  const ToolbarButton = ({
    icon: Icon,
    onClick,
    title,
  }: {
    icon: React.ComponentType<{ className?: string }>;
    onClick: () => void;
    title: string;
  }) => (
    <button
      type="button"
      onMouseDown={(e) => {
        e.preventDefault();
        saveSelection();
      }}
      onClick={onClick}
      title={title}
      disabled={disabled}
      className="p-1.5 rounded hover:bg-muted/80 transition-colors disabled:opacity-50"
    >
      <Icon className="h-4 w-4" />
    </button>
  );

  const ColorGrid = ({ colors, onSelect }: { colors: string[]; onSelect: (color: string) => void }) => (
    <div className="grid grid-cols-6 gap-1 p-2">
      {colors.map((color) => (
        <button
          key={color}
          type="button"
          onClick={() => onSelect(color)}
          className="w-6 h-6 rounded border border-border/50 hover:scale-110 transition-transform"
          style={{ backgroundColor: color }}
          title={color}
        />
      ))}
    </div>
  );

  return (
    <div ref={containerRef} className={cn('relative rounded-lg border border-border/50', className)}>
      {/* Toolbar — sticks to the top of the scrolling editor pane so it stays
          reachable while editing long topics. */}
      {!disabled && (
        <div className="sticky top-0 z-20 rounded-t-lg flex items-center gap-0.5 p-2 bg-muted/40 supports-[backdrop-filter]:bg-muted/70 backdrop-blur border-b border-border/50 flex-wrap">

          {/* Font Size */}
          <Popover open={fontSizeOpen} onOpenChange={setFontSizeOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  saveSelection();
                }}
                title="Font Size"
                disabled={disabled}
                className="flex items-center gap-1 px-2 py-1 rounded hover:bg-muted/80 transition-colors disabled:opacity-50 text-sm"
              >
                <Type className="h-4 w-4" />
                <span className="text-xs">Size</span>
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-32 p-1 bg-popover border border-border" align="start">
              {FONT_SIZES.map((size) => (
                <button
                  key={size.value}
                  type="button"
                  onClick={() => {
                    execCommand('fontSize', size.value);
                    setFontSizeOpen(false);
                  }}
                  className="w-full text-left px-3 py-1.5 text-sm hover:bg-muted rounded transition-colors"
                >
                  {size.label}
                </button>
              ))}
            </PopoverContent>
          </Popover>

          <div className="w-px h-5 bg-border mx-1" />

          <ToolbarButton icon={Bold} onClick={() => execCommand('bold')} title="Bold" />
          <ToolbarButton icon={Italic} onClick={() => execCommand('italic')} title="Italic" />
          <ToolbarButton icon={Underline} onClick={() => execCommand('underline')} title="Underline" />

          <div className="w-px h-5 bg-border mx-1" />

          {/* Font Color */}
          <Popover open={fontColorOpen} onOpenChange={setFontColorOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  saveSelection();
                }}
                title="Font Color"
                disabled={disabled}
                className="p-1.5 rounded hover:bg-muted/80 transition-colors disabled:opacity-50"
              >
                <Palette className="h-4 w-4" />
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0 bg-popover border border-border" align="start">
              <ColorGrid
                colors={FONT_COLORS}
                onSelect={(color) => {
                  execCommand('foreColor', color);
                  setFontColorOpen(false);
                }}
              />
            </PopoverContent>
          </Popover>

          {/* Highlight Color */}
          <Popover open={highlightOpen} onOpenChange={setHighlightOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  saveSelection();
                }}
                title="Highlight"
                disabled={disabled}
                className="p-1.5 rounded hover:bg-muted/80 transition-colors disabled:opacity-50"
              >
                <Highlighter className="h-4 w-4" />
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0 bg-popover border border-border" align="start">
              <ColorGrid
                colors={HIGHLIGHT_COLORS}
                onSelect={(color) => {
                  execCommand('hiliteColor', color);
                  setHighlightOpen(false);
                }}
              />
            </PopoverContent>
          </Popover>

          <div className="w-px h-5 bg-border mx-1" />

          <ToolbarButton icon={AlignLeft} onClick={() => execCommand('justifyLeft')} title="Align Left" />
          <ToolbarButton icon={AlignCenter} onClick={() => execCommand('justifyCenter')} title="Center" />
          <ToolbarButton icon={AlignRight} onClick={() => execCommand('justifyRight')} title="Align Right" />

          <div className="w-px h-5 bg-border mx-1" />

          <ToolbarButton icon={List} onClick={() => execCommand('insertUnorderedList')} title="Bulleted list" />
          <ToolbarButton icon={ListOrdered} onClick={() => execCommand('insertOrderedList')} title="Numbered list" />
          <ToolbarButton icon={Quote} onClick={() => execCommand('formatBlock', '<blockquote>')} title="Quote" />

          <div className="w-px h-5 bg-border mx-1" />

          {onUploadImage && (
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); saveSelection(); }}
              onClick={() => fileRef.current?.click()}
              title="Insert image or GIF"
              disabled={disabled || uploading}
              className="flex items-center gap-1 px-2 py-1 rounded hover:bg-muted/80 transition-colors disabled:opacity-50 text-xs"
            >
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />}
              Upload image / GIF
            </button>
          )}

          {onPickFromLibrary && (
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); saveSelection(); }}
              onClick={async () => {
                const picked = await onPickFromLibrary();
                if (picked?.url) insertImage(picked.url, picked.alt || 'Image');
              }}
              title="Insert an image from your media library"
              disabled={disabled}
              className="flex items-center gap-1 px-2 py-1 rounded hover:bg-muted/80 transition-colors disabled:opacity-50 text-xs"
            >
              <ImageIcon className="h-4 w-4" />
              From library
            </button>
          )}

          <ToolbarButton
            icon={RemoveFormatting}
            onClick={() => {
              execCommand('removeFormat');
              execCommand('unlink');
            }}
            title="Clear Formatting"
          />
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*,image/gif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void uploadAndInsert(f);
          e.target.value = '';
        }}
      />

      {/* Editor Area */}
      <div
        ref={editorRef}
        contentEditable={!disabled}
        onInput={handleInput}
        onPaste={handlePaste}
        onDrop={handleDrop}
        onDragOver={(e) => { if (!disabled && onUploadImage) e.preventDefault(); }}
        onClick={handleEditorClick}
        onKeyDown={handleKeyDown}
        onFocus={() => {
          // Ensure default font size when editor is focused and empty
          if (editorRef.current && !editorRef.current.innerHTML.trim()) {
            document.execCommand('fontSize', false, DEFAULT_FONT_SIZE);
          }
        }}
        data-placeholder={placeholder}
        data-inkd-surface=""
        suppressContentEditableWarning
        className={cn(
          'min-h-[200px] p-4 prose prose-invert prose-sm max-w-none',
          'focus:outline-none',
          'empty:before:content-[attr(data-placeholder)] empty:before:text-muted-foreground empty:before:pointer-events-none',
          disabled && 'opacity-60 cursor-not-allowed'
        )}
        style={{ fontSize: '1.125rem' }} // Base medium font size
      />

      {selectedBox && !disabled && (
        <ImageControlBar
          top={selectedBox.top}
          left={selectedBox.left}
          alt={selectedBox.alt}
          onAction={applyImageAction}
        />
      )}
    </div>
  );
}
