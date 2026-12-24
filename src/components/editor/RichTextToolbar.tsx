import { useState, useCallback, useRef, useEffect, forwardRef } from 'react';
import { 
  Bold, Italic, Underline, Strikethrough, 
  List, ListOrdered, AlignLeft, AlignCenter, AlignRight,
  Palette, Type, ChevronDown, RemoveFormatting, Minus, Quote
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface RichTextToolbarProps {
  editorRef: React.RefObject<HTMLDivElement>;
  onContentChange?: () => void;
}

const fontSizes = [
  { label: 'Small', value: '2' },
  { label: 'Normal', value: '3' },
  { label: 'Medium', value: '4' },
  { label: 'Large', value: '5' },
  { label: 'X-Large', value: '6' },
  { label: 'Huge', value: '7' },
];

const colors = [
  '#ffffff', '#000000', '#ef4444', '#f97316', '#f59e0b', 
  '#22c55e', '#3b82f6', '#8b5cf6', '#ec4899', '#64748b',
  '#fecaca', '#fed7aa', '#fef08a', '#bbf7d0', '#bfdbfe',
  '#ddd6fe', '#fbcfe8', '#f1f5f9', '#1e293b', '#0f172a'
];

const QUOTE_THEMES = [
  { key: 'classic', label: 'Classic (serif)' },
  { key: 'modern', label: 'Modern' },
  { key: 'highlight', label: 'Highlight' },
  { key: 'handwritten', label: 'Handwritten' },
  { key: 'minimal', label: 'Minimal' },
];

export function RichTextToolbar({ editorRef, onContentChange }: RichTextToolbarProps) {
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [showBgColorPicker, setShowBgColorPicker] = useState(false);
  const [showFontSizePicker, setShowFontSizePicker] = useState(false);
  const [showQuotePicker, setShowQuotePicker] = useState(false);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const savedRangeRef = useRef<Range | null>(null);

  const saveSelection = useCallback(() => {
    const editorEl = editorRef.current;
    const selection = window.getSelection();
    if (!editorEl || !selection || selection.rangeCount === 0) return;

    const range = selection.getRangeAt(0);
    // Only save selections that are inside the editor.
    if (editorEl.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  }, [editorRef]);

  const restoreSelection = useCallback(() => {
    const editorEl = editorRef.current;
    const range = savedRangeRef.current;
    if (!editorEl || !range) return;

    editorEl.focus();
    const selection = window.getSelection();
    if (!selection) return;
    selection.removeAllRanges();
    selection.addRange(range);
  }, [editorRef]);

  // Close dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setShowColorPicker(false);
        setShowBgColorPicker(false);
        setShowFontSizePicker(false);
        setShowQuotePicker(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Track selection changes while user is in the editor.
  useEffect(() => {
    const onSelectionChange = () => saveSelection();
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [saveSelection]);

  const applyCommand = useCallback((command: string, value?: string) => {
    // Preserve selection even when user clicks toolbar buttons.
    restoreSelection();
    document.execCommand(command, false, value);
    saveSelection();
    onContentChange?.();
  }, [onContentChange, restoreSelection, saveSelection]);

  const handleToolbarAction = useCallback((action: () => void) => {
    return (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      action();
    };
  }, []);

  const toggleBold = () => applyCommand('bold');
  const toggleItalic = () => applyCommand('italic');
  const toggleUnderline = () => applyCommand('underline');
  const toggleStrikethrough = () => applyCommand('strikeThrough');
  
  const alignLeft = () => applyCommand('justifyLeft');
  const alignCenter = () => applyCommand('justifyCenter');
  const alignRight = () => applyCommand('justifyRight');

  const insertBulletList = () => {
    applyCommand('insertUnorderedList');
  };

  const insertNumberedList = () => {
    applyCommand('insertOrderedList');
  };

  const setFontSize = (size: string) => {
    applyCommand('fontSize', size);
    setShowFontSizePicker(false);
  };

  const setFontColor = (color: string) => {
    applyCommand('foreColor', color);
    setShowColorPicker(false);
  };

  const setBgColor = (color: string) => {
    applyCommand('hiliteColor', color);
    setShowBgColorPicker(false);
  };

  const removeFormatting = () => {
    restoreSelection();
    document.execCommand('removeFormat', false);
    document.execCommand('unlink', false);
    saveSelection();
    onContentChange?.();
  };

  const insertHorizontalRule = () => {
    applyCommand('insertHorizontalRule');
  };

  const applyQuoteTheme = (theme: string) => {
    restoreSelection();
    const editorEl = editorRef.current;
    const selection = window.getSelection();
    if (!editorEl || !selection || selection.rangeCount === 0) {
      setShowQuotePicker(false);
      return;
    }
    const range = selection.getRangeAt(0);
    // Find existing blockquote ancestor within editor
    let node: Node | null = range.commonAncestorContainer;
    let bq: HTMLElement | null = null;
    while (node && node !== editorEl) {
      if ((node as HTMLElement).tagName === 'BLOCKQUOTE') { bq = node as HTMLElement; break; }
      node = node.parentNode;
    }
    if (bq) {
      // Replace theme class
      bq.className = bq.className.replace(/quote-theme-\w+/g, '').trim();
      bq.classList.add(`quote-theme-${theme}`);
    } else {
      const text = range.toString() || 'Your quote here';
      const el = document.createElement('blockquote');
      el.className = `quote-theme-${theme}`;
      el.innerHTML = text.replace(/\n/g, '<br>');
      range.deleteContents();
      range.insertNode(el);
      // Move cursor after
      const after = document.createRange();
      after.setStartAfter(el);
      after.collapse(true);
      selection.removeAllRanges();
      selection.addRange(after);
    }
    saveSelection();
    onContentChange?.();
    setShowQuotePicker(false);
  };

  const ToolButton = forwardRef<
    HTMLButtonElement,
    {
      icon: React.ComponentType<{ className?: string }>;
      onClick: (e: React.MouseEvent) => void;
      title: string;
    }
  >(({ icon: Icon, onClick, title }, ref) => (
    <button
      ref={ref}
      type="button"
      onMouseDown={(e) => {
        saveSelection();
        e.preventDefault();
      }}
      onClick={onClick}
      title={title}
      className="p-1.5 rounded hover:bg-muted transition-colors"
    >
      <Icon className="h-4 w-4" />
    </button>
  ));

  const Divider = () => <div className="w-px h-5 bg-border mx-1" />;

  return (
    <div ref={toolbarRef} className="flex flex-wrap items-center gap-0.5 p-2 bg-muted/50 rounded-lg border border-border/50 mb-3">
      {/* Font Size Dropdown */}
      <div className="relative">
        <button
          type="button"
          onMouseDown={(e) => {
            saveSelection();
            e.preventDefault();
          }}
          onClick={handleToolbarAction(() => {
            setShowFontSizePicker(!showFontSizePicker);
            setShowColorPicker(false);
            setShowBgColorPicker(false);
          })}
          title="Font Size"
          className="p-1.5 rounded hover:bg-muted transition-colors flex items-center gap-1"
        >
          <Type className="h-4 w-4" />
          <ChevronDown className="h-3 w-3" />
        </button>
        {showFontSizePicker && (
          <div className="absolute top-full left-0 mt-1 p-1 bg-popover border border-border rounded-lg shadow-lg z-50 min-w-[120px]">
            {fontSizes.map((size) => (
              <button
                key={size.value}
                type="button"
                onMouseDown={(e) => {
                  saveSelection();
                  e.preventDefault();
                }}
                onClick={handleToolbarAction(() => setFontSize(size.value))}
                className="w-full px-3 py-1.5 text-left text-sm hover:bg-muted rounded transition-colors"
              >
                {size.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <Divider />

      {/* Text Formatting */}
      <ToolButton icon={Bold} onClick={handleToolbarAction(toggleBold)} title="Bold (Ctrl+B)" />
      <ToolButton icon={Italic} onClick={handleToolbarAction(toggleItalic)} title="Italic (Ctrl+I)" />
      <ToolButton icon={Underline} onClick={handleToolbarAction(toggleUnderline)} title="Underline (Ctrl+U)" />
      <ToolButton icon={Strikethrough} onClick={handleToolbarAction(toggleStrikethrough)} title="Strikethrough" />

      <Divider />

      {/* Font Color */}
      <div className="relative">
        <button
          type="button"
          onMouseDown={(e) => {
            saveSelection();
            e.preventDefault();
          }}
          onClick={handleToolbarAction(() => {
            setShowColorPicker(!showColorPicker);
            setShowBgColorPicker(false);
            setShowFontSizePicker(false);
          })}
          title="Text Color"
          className="p-1.5 rounded hover:bg-muted transition-colors flex items-center gap-1"
        >
          <Palette className="h-4 w-4" />
          <span className="text-xs">A</span>
        </button>
        {showColorPicker && (
          <div className="absolute top-full left-0 mt-1 p-2 bg-popover border border-border rounded-lg shadow-lg z-50 grid grid-cols-5 gap-1">
            {colors.map((color) => (
              <button
                key={color}
                type="button"
                onMouseDown={(e) => {
                  saveSelection();
                  e.preventDefault();
                }}
                onClick={handleToolbarAction(() => setFontColor(color))}
                className="w-6 h-6 rounded border border-border/50 hover:scale-110 transition-transform"
                style={{ backgroundColor: color }}
                title={color}
              />
            ))}
          </div>
        )}
      </div>

      {/* Background Color */}
      <div className="relative">
        <button
          type="button"
          onMouseDown={(e) => {
            saveSelection();
            e.preventDefault();
          }}
          onClick={handleToolbarAction(() => {
            setShowBgColorPicker(!showBgColorPicker);
            setShowColorPicker(false);
            setShowFontSizePicker(false);
          })}
          title="Highlight Color"
          className="p-1.5 rounded hover:bg-muted transition-colors"
        >
          <span className="w-4 h-4 rounded bg-yellow-300 border border-border/50 block" />
        </button>
        {showBgColorPicker && (
          <div className="absolute top-full left-0 mt-1 p-2 bg-popover border border-border rounded-lg shadow-lg z-50 grid grid-cols-5 gap-1">
            {colors.map((color) => (
              <button
                key={color}
                type="button"
                onMouseDown={(e) => {
                  saveSelection();
                  e.preventDefault();
                }}
                onClick={handleToolbarAction(() => setBgColor(color))}
                className="w-6 h-6 rounded border border-border/50 hover:scale-110 transition-transform"
                style={{ backgroundColor: color }}
                title={color}
              />
            ))}
            <button
              type="button"
              onMouseDown={(e) => {
                saveSelection();
                e.preventDefault();
              }}
              onClick={handleToolbarAction(() => setBgColor('transparent'))}
              className="w-6 h-6 rounded border border-border/50 hover:scale-110 transition-transform bg-background text-xs flex items-center justify-center"
              title="Remove highlight"
            >
              ✕
            </button>
          </div>
        )}
      </div>

      <Divider />

      {/* Alignment */}
      <ToolButton icon={AlignLeft} onClick={handleToolbarAction(alignLeft)} title="Align Left" />
      <ToolButton icon={AlignCenter} onClick={handleToolbarAction(alignCenter)} title="Align Center" />
      <ToolButton icon={AlignRight} onClick={handleToolbarAction(alignRight)} title="Align Right" />

      <Divider />

      {/* Lists */}
      <ToolButton icon={List} onClick={handleToolbarAction(insertBulletList)} title="Bullet List" />
      <ToolButton icon={ListOrdered} onClick={handleToolbarAction(insertNumberedList)} title="Numbered List" />

      <Divider />

      {/* Extras */}
      <ToolButton icon={Minus} onClick={handleToolbarAction(insertHorizontalRule)} title="Horizontal Line" />

      {/* Quote / Letter theme */}
      <div className="relative">
        <button
          type="button"
          onMouseDown={(e) => { saveSelection(); e.preventDefault(); }}
          onClick={handleToolbarAction(() => {
            setShowQuotePicker(!showQuotePicker);
            setShowColorPicker(false);
            setShowBgColorPicker(false);
            setShowFontSizePicker(false);
          })}
          title="Quote / Letter theme"
          className="p-1.5 rounded hover:bg-muted transition-colors flex items-center gap-1"
        >
          <Quote className="h-4 w-4" />
          <ChevronDown className="h-3 w-3" />
        </button>
        {showQuotePicker && (
          <div className="absolute top-full right-0 mt-1 p-1 bg-popover border border-border rounded-lg shadow-lg z-50 min-w-[180px]">
            {QUOTE_THEMES.map((t) => (
              <button
                key={t.key}
                type="button"
                onMouseDown={(e) => { saveSelection(); e.preventDefault(); }}
                onClick={handleToolbarAction(() => applyQuoteTheme(t.key))}
                className="w-full px-3 py-1.5 text-left text-sm hover:bg-muted rounded transition-colors"
              >
                <span className={`quote-theme-${t.key} block !p-1.5 !text-xs !rounded`}>{t.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <ToolButton icon={RemoveFormatting} onClick={handleToolbarAction(removeFormatting)} title="Clear Formatting" />
    </div>
  );
}
