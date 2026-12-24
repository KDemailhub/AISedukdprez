import { Headphones, MonitorPlay } from 'lucide-react';
import type { Course, Topic } from '@/hooks/useCourses';
import {
  PREVIEW_DEVICES,
  SLIDE_RATIO,
  type PreviewDevice,
} from '@/lib/authoringLayout';
import { PodcastTopicSlide } from '@/components/podcast/PodcastTopicSlide';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export type PlaybackPreviewMode = 'presenter' | 'podcast';

interface LivePlaybackPreviewProps {
  course: Course;
  topic: Topic;
  content: string;
  background: { url: string | null; color: string };
  device: PreviewDevice;
  mode: PlaybackPreviewMode;
  onDeviceChange: (device: PreviewDevice) => void;
  onModeChange: (mode: PlaybackPreviewMode) => void;
  className?: string;
}

/**
 * A non-interactive authoring monitor. It deliberately uses the same stored
 * HTML, sanitiser, stage classes and fixed authoring width as Presenter,
 * Podcast Canvas and the offline viewer. The editor itself never changes size.
 */
export function LivePlaybackPreview({
  course,
  topic,
  content,
  background,
  device,
  mode,
  onDeviceChange,
  onModeChange,
  className,
}: LivePlaybackPreviewProps) {
  const deviceDef = PREVIEW_DEVICES.find((item) => item.id === device) ?? PREVIEW_DEVICES[0];
  const isPodcastCanvas = mode === 'podcast' && ((topic as Topic & { podcast_canvas_enabled?: boolean }).podcast_canvas_enabled ?? false);

  return (
    <section className={cn('flex min-h-0 flex-col bg-card', className)} aria-label="Live playback preview">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 p-2">
        <div className="flex items-center gap-1 rounded-md bg-muted p-1">
          <Button
            type="button"
            size="sm"
            variant={mode === 'presenter' ? 'secondary' : 'ghost'}
            className="h-8 gap-1.5 px-2"
            onClick={() => onModeChange('presenter')}
          >
            <MonitorPlay className="h-3.5 w-3.5" /> Presenter
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === 'podcast' ? 'secondary' : 'ghost'}
            className="h-8 gap-1.5 px-2"
            onClick={() => onModeChange('podcast')}
          >
            <Headphones className="h-3.5 w-3.5" /> Podcast
          </Button>
        </div>
        <span className="text-[10px] text-muted-foreground">
          {mode === 'podcast' ? (isPodcastCanvas ? 'Canvas playback' : 'Regular playback') : 'Regular presentation'}
        </span>
      </div>

      <div className="flex items-center justify-center gap-1 border-b border-border/60 p-2">
        {PREVIEW_DEVICES.map((item) => {
          const active = item.id === device;
          return (
            <Button
              key={item.id}
              type="button"
              size="sm"
              variant={active ? 'default' : 'ghost'}
              className="h-8 px-2 text-xs"
              aria-pressed={active}
              onClick={() => onDeviceChange(item.id)}
            >
              {item.label}
            </Button>
          );
        })}
      </div>

      <div className="flex min-h-0 flex-1 items-start justify-center overflow-auto bg-muted/30 p-3">
        <div
          className="relative flex w-full items-center justify-center overflow-hidden border border-border/60 bg-muted/60 shadow-lg"
          style={{
            maxWidth: device === 'phone' ? 220 : device === 'tablet' ? 420 : 640,
            aspectRatio: String(deviceDef.ratio),
          }}
        >
          {/* The audience always sees a 16:9 slide, so the preview letterboxes
              the same 16:9 stage inside the device shape instead of stretching
              to it — the grey bands are the honest unusable area. */}
          <div
            className="relative w-full overflow-hidden bg-background"
            style={{
              aspectRatio: String(SLIDE_RATIO),
              maxHeight: '100%',
              background: background.url
                ? `center/cover no-repeat url(${background.url})`
                : background.color,
            }}
          >
          {background.url && <div className="pointer-events-none absolute inset-0 bg-background/45" />}
          {/* Same recipe as playback: lay the slide out once at 1600x900 and
              scale the whole box, so the preview shows the scaled-down real
              slide instead of a cropped, scrolling one. */}
          <div className="absolute inset-0">
            <PodcastTopicSlide
              title={topic.title}
              content={content}
              textTemplate={(topic as Topic & { text_template?: string }).text_template}
              className="h-full w-full"
            />
          </div>
          <div className="pointer-events-none absolute bottom-1.5 right-1.5 rounded bg-background/80 px-1.5 py-0.5 text-[9px] text-foreground shadow-sm">
            {deviceDef.label} · actual size
          </div>
          </div>
        </div>
      </div>
      <p className="border-t border-border/60 px-3 py-2 text-[10px] leading-snug text-muted-foreground">
        Live content only. Podcast narration stays hidden from the audience.
      </p>
    </section>
  );
}