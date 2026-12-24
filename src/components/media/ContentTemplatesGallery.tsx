import { useState } from 'react';
import { LayoutGrid, Columns2, Image as ImageIcon, Quote, Clock, ListChecks, Layers, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { MediaItem } from '@/hooks/useMedia';
import { Progress } from '@/components/ui/progress';

interface LayoutTemplate {
  id: string;
  name: string;
  description: string;
  icon: React.ReactNode;
  /** Build an INSERTABLE BLOCK that will be appended to existing content (additive). */
  buildBlock: (media: MediaItem[]) => string;
}

function buildMediaHtml(media: MediaItem[]): string {
  const images = media.filter(m => m.type === 'image');
  if (images.length === 0) {
    return `<div style="display:flex;align-items:center;justify-content:center;padding:24px;border-radius:12px;background:hsla(217 91% 60% / 0.08);border:2px dashed hsla(217 91% 60% / 0.3);min-height:100px;"><p style="text-align:center;opacity:0.6;font-size:14px;">Link media to this topic to see it here</p></div>`;
  }
  if (images.length === 1) {
    return `<img src="${images[0].url}" alt="${images[0].display_name}" style="max-width:100%;height:auto;border-radius:12px;object-fit:cover;" />`;
  }
  return `<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;">${images.map(img =>
    `<img src="${img.url}" alt="${img.display_name}" style="max-width:100%;height:auto;border-radius:8px;object-fit:cover;aspect-ratio:4/3;" />`
  ).join('')}</div>`;
}

const PLACEHOLDER = `<p><em>Write here…</em></p>`;

const LAYOUT_TEMPLATES: LayoutTemplate[] = [
  {
    id: 'text-left-media-right',
    name: 'Two-column (Text + Media)',
    description: 'Insert a two-column block with text on the left and linked images on the right.',
    icon: <Columns2 className="h-5 w-5" />,
    buildBlock: (media) => `<div class="template-two-col" style="display:flex;gap:24px;align-items:flex-start;flex-wrap:wrap;">
<div style="flex:1 1 320px;min-width:0;">${PLACEHOLDER}</div>
<div style="flex:1 1 320px;min-width:0;">${buildMediaHtml(media)}</div>
</div><p><br/></p>`,
  },
  {
    id: 'hero-image-content',
    name: 'Hero image block',
    description: 'Insert a large hero image followed by a paragraph placeholder.',
    icon: <ImageIcon className="h-5 w-5" />,
    buildBlock: (media) => {
      const images = media.filter(m => m.type === 'image');
      const heroImg = images[0];
      const heroHtml = heroImg
        ? `<img src="${heroImg.url}" alt="${heroImg.display_name}" style="max-width:100%;height:auto;border-radius:16px;object-fit:cover;max-height:400px;" />`
        : `<div style="padding:32px;border-radius:16px;background:hsla(217 91% 60% / 0.08);border:2px dashed hsla(217 91% 60% / 0.3);text-align:center;opacity:0.6;">Link an image to use as hero</div>`;
      return `<div class="template-hero" style="margin:16px 0;">
<div style="margin-bottom:16px;">${heroHtml}</div>
${PLACEHOLDER}
</div>`;
    },
  },
  {
    id: 'quote-highlight',
    name: 'Quote / highlight block',
    description: 'Insert an attention-grabbing quote block.',
    icon: <Quote className="h-5 w-5" />,
    buildBlock: () => `<div class="template-quote" style="margin:16px 0;">
<div class="template-quote-block" style="border-left:4px solid hsl(217 91% 60%);padding:16px 24px;background:hsla(217 91% 60% / 0.08);border-radius:0 12px 12px 0;">
${PLACEHOLDER}
</div>
</div>`,
  },
  {
    id: 'timeline-steps',
    name: 'Timeline step',
    description: 'Insert one timeline milestone. Add more for more steps.',
    icon: <Clock className="h-5 w-5" />,
    buildBlock: () => `<div class="template-timeline" style="margin:16px 0;">
<div class="template-timeline-track" style="border-left:3px solid hsl(217 91% 60%);margin-left:8px;padding-left:24px;">
<div style="position:relative;padding-bottom:16px;">
<div style="position:absolute;left:-33px;top:2px;width:16px;height:16px;border-radius:50%;background:hsl(217 91% 60%);border:3px solid hsl(222 47% 6%);"></div>
${PLACEHOLDER}
</div>
</div>
</div>`,
  },
  {
    id: 'checklist-style',
    name: 'Checklist card',
    description: 'Insert a soft callout card for checklist-style content.',
    icon: <ListChecks className="h-5 w-5" />,
    buildBlock: () => `<div class="template-checklist" style="background:hsla(217 91% 60% / 0.05);border-radius:12px;padding:20px;margin:16px 0;">
${PLACEHOLDER}
</div>`,
  },
];

/** Strip our template wrappers from HTML, keeping inner text/media intact. */
function stripTemplateWrappers(html: string): string {
  if (!html) return '';
  if (typeof window === 'undefined' || !window.DOMParser) return html;
  const doc = new DOMParser().parseFromString(`<div id="__root">${html}</div>`, 'text/html');
  const root = doc.getElementById('__root');
  if (!root) return html;
  const selectors = ['.template-two-col', '.template-hero', '.template-quote', '.template-quote-block', '.template-timeline', '.template-timeline-track', '.template-checklist'];
  let changed = true;
  let safety = 0;
  while (changed && safety < 20) {
    changed = false;
    safety++;
    for (const sel of selectors) {
      root.querySelectorAll(sel).forEach((el) => {
        const parent = el.parentNode;
        if (!parent) return;
        while (el.firstChild) parent.insertBefore(el.firstChild, el);
        parent.removeChild(el);
        changed = true;
      });
    }
  }
  return root.innerHTML;
}


export type BatchApplyScope = 'single' | 'all-topics' | 'selected-courses';

interface ContentTemplatesGalleryProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInsert: (html: string) => void;
  currentContent?: string;
  attachedMedia?: MediaItem[];
  mediaItems?: MediaItem[];
  /** For batch apply - all topics in current course */
  courseTopics?: { id: string; content: string | null }[];
  /** For batch apply - get media for a topic */
  getMediaForTopic?: (topicId: string) => MediaItem[];
  /** For batch apply - save topic content */
  onBatchUpdate?: (updates: { topicId: string; content: string }[]) => Promise<void>;
}

export function ContentTemplatesGallery({ 
  open, 
  onOpenChange, 
  onInsert, 
  currentContent = '',
  attachedMedia = [],
  courseTopics,
  getMediaForTopic,
  onBatchUpdate,
}: ContentTemplatesGalleryProps) {
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [batchMode, setBatchMode] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const imageCount = attachedMedia.filter(m => m.type === 'image').length;
  const canBatchApply = !!courseTopics && !!getMediaForTopic && !!onBatchUpdate;

  const handleApply = (template: LayoutTemplate) => {
    const block = template.buildBlock(attachedMedia);
    // Additive: append the new block to the existing content.
    const html = (currentContent || '').trim() + block;
    onInsert(html);
    onOpenChange(false);
  };

  const handleReset = () => {
    onInsert(stripTemplateWrappers(currentContent || ''));
    onOpenChange(false);
  };

  const handleBatchApply = async (template: LayoutTemplate) => {
    if (!courseTopics || !getMediaForTopic || !onBatchUpdate) return;

    const total = courseTopics.length;
    setBatchProgress({ done: 0, total });

    const updates: { topicId: string; content: string }[] = [];
    for (let i = 0; i < courseTopics.length; i++) {
      const t = courseTopics[i];
      const media = getMediaForTopic(t.id);
      const block = template.buildBlock(media);
      const html = (t.content || '').trim() + block;
      updates.push({ topicId: t.id, content: html });
      setBatchProgress({ done: i + 1, total });
    }

    await onBatchUpdate(updates);
    setBatchProgress(null);
    setBatchMode(false);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LayoutGrid className="h-5 w-5 text-primary" />
            Layout Templates
          </DialogTitle>
          <DialogDescription className="text-xs">
            {batchMode
              ? `Insert a layout block into all ${courseTopics?.length || 0} topics in this course.`
              : `Insert a layout block into the current topic (${imageCount} linked image${imageCount !== 1 ? 's' : ''}). Existing content is preserved.`
            }
          </DialogDescription>
        </DialogHeader>

        {/* Batch toggle */}
        {canBatchApply && (
          <div className="flex items-center gap-2 mb-2">
            <button
              onClick={() => setBatchMode(false)}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-medium transition-colors',
                !batchMode ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'
              )}
            >
              This Topic
            </button>
            <button
              onClick={() => setBatchMode(true)}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5',
                batchMode ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'
              )}
            >
              <Layers className="h-3.5 w-3.5" />
              All Topics ({courseTopics?.length || 0})
            </button>
          </div>
        )}

        {/* Reset to default */}
        {!batchMode && (
          <button
            onClick={handleReset}
            className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted hover:bg-muted/80 border border-border/50 text-xs transition-colors self-start"
            title="Remove all layout templates from this topic, keep the text and media"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset to default (remove templates)
          </button>
        )}

        {/* Batch progress */}
        {batchProgress && (
          <div className="mb-3">
            <Progress value={(batchProgress.done / batchProgress.total) * 100} className="h-2" />
            <p className="text-xs text-muted-foreground mt-1">
              Applied to {batchProgress.done}/{batchProgress.total} topics...
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2">
          {LAYOUT_TEMPLATES.map((template) => (
            <div
              key={template.id}
              className={cn(
                'border border-border/60 rounded-xl p-4 cursor-pointer card-lift group',
                previewId === template.id && 'border-primary ring-1 ring-primary/30'
              )}
              onClick={() => setPreviewId(previewId === template.id ? null : template.id)}
            >
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-primary/10 text-primary">
                  {template.icon}
                </div>
                <div className="flex-1">
                  <h4 className="text-sm font-semibold">{template.name}</h4>
                  <p className="text-[11px] text-muted-foreground">{template.description}</p>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    batchMode ? handleBatchApply(template) : handleApply(template);
                  }}
                  disabled={!!batchProgress}
                  className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition-colors opacity-0 group-hover:opacity-100 disabled:opacity-50"
                >
                  {batchMode ? 'Insert in all' : 'Insert'}
                </button>
              </div>

              {previewId === template.id && !batchMode && (
                <div className="mt-3 pt-3 border-t border-border/50">
                  <p className="text-[10px] text-muted-foreground mb-2">Preview of the block that will be inserted:</p>
                  <div
                    className="prose-content text-xs p-3 bg-muted/30 rounded-lg max-h-48 overflow-y-auto presenter-template-view"
                    dangerouslySetInnerHTML={{ __html: template.buildBlock(attachedMedia) }}
                  />
                  <button
                    onClick={(e) => { e.stopPropagation(); handleApply(template); }}
                    className="w-full mt-3 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
                  >
                    Insert this block
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
