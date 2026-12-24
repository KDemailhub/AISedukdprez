import { useState } from 'react';
import { Palette, Check, Sparkles, Type, Heading1, Heading2, List as ListIcon, ListOrdered, Quote, Minus, MessageSquare } from 'lucide-react';
import { cn } from '@/lib/utils';
import { TEXT_TEMPLATES, type TextTemplateDef } from '@/lib/textTemplate';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';

interface TextTemplatesProps {
  /** Called with the preset id ('default' clears the preset). */
  onApply: (templateId: string) => void;
  /** Currently persisted preset id. */
  value?: string | null;
  disabled?: boolean;
}

export function TextTemplates({ onApply, value, disabled }: TextTemplatesProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'insert' | 'style'>('insert');
  const selectedId = value || 'default';

  const applyTemplate = (template: TextTemplateDef) => {

    onApply(template.id);
    setOpen(false);
  };

  const insertBlock = (html: string) => {
    // Try to insert at cursor inside the currently focused contenteditable.
    // Fall back gracefully if nothing is focused.
    const active = document.activeElement as HTMLElement | null;
    const editable =
      (active && active.getAttribute('contenteditable') === 'true' ? active : null)
      || (document.querySelector('.inkd-text-template [contenteditable="true"]') as HTMLElement | null);
    if (editable) {
      editable.focus();
      // execCommand is deprecated but still the most reliable insertion path in contentEditable.
      const ok = document.execCommand('insertHTML', false, html);
      if (ok) {
        // Fire input event so React contenteditable wrappers pick up the change.
        editable.dispatchEvent(new Event('input', { bubbles: true }));
        setOpen(false);
        return;
      }
    }
    // Nothing focused — just close; user can click into editor first.
    setOpen(false);
  };

  const TEXT_BLOCKS: { id: string; label: string; icon: any; html: string }[] = [
    { id: 'h1', label: 'Heading 1', icon: Heading1, html: '<h1>Heading</h1><p><br/></p>' },
    { id: 'h2', label: 'Heading 2', icon: Heading2, html: '<h2>Subheading</h2><p><br/></p>' },
    { id: 'ul', label: 'Bulleted list', icon: ListIcon, html: '<ul><li>Item</li><li>Item</li></ul><p><br/></p>' },
    { id: 'ol', label: 'Numbered list', icon: ListOrdered, html: '<ol><li>Step</li><li>Step</li></ol><p><br/></p>' },
    { id: 'quote', label: 'Quote', icon: Quote, html: '<blockquote class="inkd-callout" style="border-left:4px solid hsl(217 91% 60%);padding:8px 16px;margin:8px 0;color:hsl(217 91% 60%);"><em>Your quote here…</em></blockquote><p><br/></p>' },
    { id: 'callout', label: 'Callout', icon: MessageSquare, html: '<div class="inkd-callout" style="background:hsla(217 91% 60% / 0.08);border:1px solid hsla(217 91% 60% / 0.3);border-radius:12px;padding:12px 16px;margin:8px 0;"><strong>Note:</strong> Add your callout…</div><p><br/></p>' },
    { id: 'divider', label: 'Divider', icon: Minus, html: '<hr style="border:none;border-top:1px solid var(--border);margin:16px 0;" /><p><br/></p>' },
  ];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted hover:bg-muted/80 border border-border/50 text-sm transition-colors disabled:opacity-50"
          title="Insert text blocks or apply a style preset"
        >
          <Type className="h-4 w-4" />
          Insert
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-2" align="start">
        <div className="flex items-center gap-1 mb-2 border-b border-border/60 pb-1">
          <button
            onClick={() => setTab('insert')}
            className={cn(
              'flex-1 text-xs px-2 py-1.5 rounded transition-colors flex items-center justify-center gap-1',
              tab === 'insert' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
            )}
          >
            <Type className="h-3.5 w-3.5" /> Insert block
          </button>
          <button
            onClick={() => setTab('style')}
            className={cn(
              'flex-1 text-xs px-2 py-1.5 rounded transition-colors flex items-center justify-center gap-1',
              tab === 'style' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
            )}
          >
            <Palette className="h-3.5 w-3.5" /> Style preset
          </button>
        </div>

        {tab === 'insert' && (
          <div className="space-y-0.5">
            <p className="px-2 py-1 text-[11px] text-muted-foreground">
              Inserts at your cursor. Click into the editor first, then choose a block.
            </p>
            {TEXT_BLOCKS.map((b) => {
              const Icon = b.icon;
              return (
                <button
                  key={b.id}
                  onClick={() => insertBlock(b.html)}
                  className="w-full flex items-center gap-2 px-2 py-2 rounded-lg hover:bg-muted text-left text-sm"
                >
                  <Icon className="h-4 w-4 text-primary flex-shrink-0" />
                  <span>{b.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {tab === 'style' && (
          <div className="space-y-1">
            <div className="flex items-center gap-2 px-2 py-1 text-[11px] text-muted-foreground">
              <Sparkles className="h-3.5 w-3.5" />
              Applies a color palette to the whole slide.
            </div>
            {TEXT_TEMPLATES.map((template) => (
            <button
              key={template.id}
              onClick={() => applyTemplate(template)}
              className={cn(
                'w-full flex items-center gap-3 px-2 py-2 rounded-lg transition-colors text-left',
                selectedId === template.id 
                  ? 'bg-primary/10 text-primary' 
                  : 'hover:bg-muted'
              )}
            >
              <div 
                className="w-10 h-10 rounded flex items-center justify-center text-lg font-bold"
                style={{ 
                  backgroundColor: template.styles.bgColor || 'transparent',
                  color: template.styles.headingColor || 'currentColor',
                  border: '1px solid var(--border)'
                }}
              >
                {template.preview}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium">{template.name}</div>
                <div className="text-xs text-muted-foreground">{template.description}</div>
              </div>
              {selectedId === template.id && (
                <Check className="h-4 w-4 text-primary flex-shrink-0" />
              )}
            </button>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}


/** Style presets rendered inline (used inside the Appearance panel). */
export function TextStylePresetList({
  value,
  onApply,
}: {
  value?: string | null;
  onApply: (templateId: string) => void;
}) {
  const selectedId = value || 'default';
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 px-1 py-1 text-[11px] text-muted-foreground">
        <Sparkles className="h-3.5 w-3.5" />
        Text style preset — applies in Editor, Presenter, Canvas and offline export.
      </div>
      <div className="max-h-48 overflow-y-auto space-y-0.5 pr-1">
        {TEXT_TEMPLATES.map((template) => (
          <button
            key={template.id}
            onClick={() => onApply(template.id)}
            className={cn(
              'w-full flex items-center gap-3 px-2 py-1.5 rounded-lg transition-colors text-left',
              selectedId === template.id ? 'bg-primary/10 text-primary' : 'hover:bg-muted'
            )}
          >
            <div
              className="w-7 h-7 rounded flex items-center justify-center text-sm font-bold border border-border"
              style={{
                backgroundColor: template.styles.bgColor || 'transparent',
                color: template.styles.headingColor || 'currentColor',
              }}
            >
              {template.preview}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-medium truncate">{template.name}</div>
            </div>
            {selectedId === template.id && <Check className="h-4 w-4 text-primary flex-shrink-0" />}
          </button>
        ))}
      </div>
    </div>
  );
}
