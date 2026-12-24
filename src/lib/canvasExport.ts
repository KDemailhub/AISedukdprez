import { signMediaUrl, storagePathFromUrl } from '@/lib/mediaUrl';
/**
 * Offline canvas export: bundles a course's entire cinematic canvas — canvas,
 * frames, subframes, free frames, presentation steps, topics, and media —
 * into a self-contained ZIP archive with a single-file HTML viewer that
 * plays back offline from `file://` in any modern browser.
 *
 * Bundle layout:
 *   <course-slug>-offline.zip
 *     index.html         (open this — viewer with manifest inlined)
 *     media/<id>.<ext>   (downloaded media assets, referenced via ./media/)
 *
 * The viewer template lives at `public/canvas-viewer-template.html` and is
 * fetched at export time so we don't ship a duplicate viewer implementation.
 */
import { slideFormatWidth } from '@/lib/authoringLayout';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { supabase } from '@/integrations/supabase/client';
import { sanitizeHtml } from '@/lib/sanitizeHtml';
import { textTemplateCss } from '@/lib/textTemplate';
import type { Course } from '@/hooks/useCourses';
import type { MediaItem } from '@/hooks/useMedia';

export interface ExportProgress {
  phase: 'gather' | 'media' | 'assemble' | 'done';
  loaded: number;
  total: number;
  message?: string;
}

function slugify(s: string): string {
  return (s || 'course')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'course';
}

function extFromUrl(url: string, type: string): string {
  try {
    const path = new URL(url, window.location.origin).pathname;
    const m = /\.([a-z0-9]{2,5})(?:$|\?)/i.exec(path);
    if (m) return m[1].toLowerCase();
  } catch {}
  if (type === 'image') return 'jpg';
  if (type === 'video') return 'mp4';
  return 'bin';
}

async function fetchBlob(url: string): Promise<Blob | null> {
  try {
    const res = await fetch(url, { credentials: 'omit', mode: 'cors' });
    if (!res.ok) return null;
    return await res.blob();
  } catch (err) {
    console.warn('[canvasExport] fetch failed', url, err);
    return null;
  }
}

export interface ExportInput {
  course: Course;
  /** All media accessible to the current user (from useMedia). */
  allMedia: MediaItem[];
  /** Resolver: which media belong to a topic, in display order. */
  getMediaForTopic: (topicId: string) => MediaItem[];
  onProgress?: (p: ExportProgress) => void;
  /**
   * Burn the tenant watermark into the exported bundle. When false the logo is
   * not downloaded at all and the viewer ships with the overlay disabled.
   * Defaults to true (previous behaviour).
   */
  includeWatermark?: boolean;
}

export async function exportCanvasBundle({ course, allMedia, getMediaForTopic, onProgress, includeWatermark = true }: ExportInput): Promise<void> {
  const emit = (p: ExportProgress) => { try { onProgress?.(p); } catch {} };

  emit({ phase: 'gather', loaded: 0, total: 1, message: 'Gathering canvas data…' });

  const topicIds = (course.topics || []).map((t) => t.id);
  const [canvasRes, framesRes, subframesRes, freeFramesRes, stepsRes, watermarkRes] = await Promise.all([
    (supabase as any).from('course_canvases').select('*').eq('course_id', course.id).maybeSingle(),
    (supabase as any).from('topic_frames').select('*').eq('course_id', course.id),
    (supabase as any).from('topic_subframes').select('*').eq('course_id', course.id),
    (supabase as any).from('free_frames').select('*').eq('course_id', course.id),
    (supabase as any).from('presentation_steps').select('*').eq('course_id', course.id).order('step_index', { ascending: true }),
    // Scoped to the signed-in user's tenant: `watermark_settings` has one row
    // per tenant, so an unfiltered maybeSingle() would throw once a second
    // tenant saves settings. Falls back to defaults when absent.
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth?.user?.id;
      if (!uid) return { data: null };
      const { data: prof } = await (supabase as any)
        .from('profiles').select('tenant_id').eq('user_id', uid).maybeSingle();
      if (!prof?.tenant_id) return { data: null };
      return await (supabase as any)
        .from('watermark_settings')
        .select('spotlight_radius_px, spotlight_dim_opacity, caption_text, logo_url, enabled_existing, opacity')
        .eq('tenant_id', prof.tenant_id)
        .maybeSingle();
    })(),
  ]);

  const canvas = canvasRes?.data ?? { width: 8000, height: 5000, background_color: '#0a0a0a', background_url: null };
  const frames = framesRes?.data ?? [];
  const subframes = subframesRes?.data ?? [];
  const freeFrames = freeFramesRes?.data ?? [];
  const steps = stepsRes?.data ?? [];
  const watermark = watermarkRes?.data ?? {};

  // Collect every media asset we need — per-topic media + backgrounds
  const topicMedia: Record<string, MediaItem[]> = {};
  const neededMediaIds = new Set<string>();
  topicIds.forEach((tid) => {
    const list = getMediaForTopic(tid) || [];
    topicMedia[tid] = list;
    list.forEach((m) => neededMediaIds.add(m.id));
  });

  const backgroundUrls = new Set<string>();
  if (canvas?.background_url) backgroundUrls.add(canvas.background_url);
  frames.forEach((f: any) => { if (f.background_url) backgroundUrls.add(f.background_url); });

  // --- Fetch the viewer template ---
  emit({ phase: 'gather', loaded: 1, total: 1, message: 'Loading viewer template…' });
  const templateRes = await fetch('/canvas-viewer-template.html');
  if (!templateRes.ok) throw new Error('Failed to load viewer template');
  const template = await templateRes.text();

  // --- Download all media into the archive ---
  const zip = new JSZip();
  const mediaDir = zip.folder('media')!;
  const mediaUrlMap = new Map<string, string>(); // media.id -> "media/<file>"
  const bgUrlMap = new Map<string, string>();     // original url -> local path

  // 3D models export as their still picture, never as the model file: a deck
  // with a handful of models would otherwise produce a ~50 MB standalone page
  // that cannot be emailed. The loss is made visible by a caption in the
  // viewer, not hidden.
  const exportUrlOf = (m: MediaItem): string | null =>
    m.type === 'model' ? (m.poster_url || null) : (m.url || null);

  const mediaList = allMedia.filter((m) => neededMediaIds.has(m.id) && exportUrlOf(m));
  const totalDownloads = mediaList.length + backgroundUrls.size;
  let done = 0;
  emit({ phase: 'media', loaded: 0, total: totalDownloads, message: 'Downloading media…' });

  await Promise.all(mediaList.map(async (m) => {
    const url = exportUrlOf(m) as string;
    const blob = await fetchBlob(url);
    done += 1;
    emit({ phase: 'media', loaded: done, total: totalDownloads, message: `Downloading ${m.display_name}` });
    if (!blob) return;
    const ext = extFromUrl(url, m.type);
    const filename = `${m.id}.${ext}`;
    mediaDir.file(filename, blob, { compression: 'STORE' });
    mediaUrlMap.set(m.id, `media/${filename}`);
  }));

  await Promise.all(Array.from(backgroundUrls).map(async (url, i) => {
    // Stored background addresses are records of a private file: sign to read.
    const readable = (await signMediaUrl(storagePathFromUrl(url))) || url;
    const blob = await fetchBlob(readable);
    done += 1;
    emit({ phase: 'media', loaded: done, total: totalDownloads, message: 'Downloading backgrounds…' });
    if (!blob) return;
    const ext = extFromUrl(url, 'image');
    const filename = `bg-${i}.${ext}`;
    mediaDir.file(filename, blob, { compression: 'STORE' });
    bgUrlMap.set(url, `media/${filename}`);
  }));

  // --- Inline assets referenced from inside the slide HTML ---
  // Images that were pasted, dropped or free-placed live in the topic content
  // itself, not in `topic_media`. Without this pass they'd still point at the
  // network and break in a truly offline bundle.
  const sanitizedTopics = (course.topics || []).map((t) => ({
    id: t.id,
    title: t.title,
    content: sanitizeHtml(t.content || ''),
    text_template: ((t as any).text_template as string | null) ?? null,
  }));

  const collectInlineUrls = (html: string): string[] => {
    if (!html) return [];
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      return Array.from(doc.querySelectorAll('img, video, source'))
        .map((el) => el.getAttribute('src') || '')
        .filter((src) => !!src && !src.startsWith('data:') && !src.startsWith('media/'));
    } catch {
      return [];
    }
  };

  const inlineUrls = new Set<string>();
  sanitizedTopics.forEach((t) => collectInlineUrls(t.content).forEach((u) => inlineUrls.add(u)));
  const watermarkLogoUrl: string | null = includeWatermark ? (watermark?.logo_url || null) : null;
  if (watermarkLogoUrl && !watermarkLogoUrl.startsWith('data:')) inlineUrls.add(watermarkLogoUrl);

  const inlineUrlMap = new Map<string, string>();
  if (inlineUrls.size > 0) {
    const inlineTotal = totalDownloads + inlineUrls.size;
    emit({ phase: 'media', loaded: done, total: inlineTotal, message: 'Downloading slide images…' });
    await Promise.all(Array.from(inlineUrls).map(async (url, i) => {
      // Slide pictures are stored as stable addresses; fetch them through a
      // short-lived viewing link, exactly like backgrounds above.
      const readable = (await signMediaUrl(storagePathFromUrl(url))) || url;
      const blob = await fetchBlob(readable);
      done += 1;
      emit({ phase: 'media', loaded: done, total: inlineTotal, message: 'Downloading slide images…' });
      if (!blob) return;
      const ext = extFromUrl(url, blob.type.startsWith('video') ? 'video' : 'image');
      const filename = `inline-${i}.${ext}`;
      mediaDir.file(filename, blob, { compression: 'STORE' });
      inlineUrlMap.set(url, `media/${filename}`);
    }));
  }

  const rewriteInline = (html: string): string => {
    if (!html || inlineUrlMap.size === 0) return html;
    let out = html;
    inlineUrlMap.forEach((local, remote) => {
      out = out.split(remote).join(local);
    });
    return out;
  };

  // --- Build manifest with local URLs ---
  emit({ phase: 'assemble', loaded: 0, total: 1, message: 'Assembling viewer…' });

  const rewriteMedia = (list: MediaItem[]) => list.map((m) => ({
    id: m.id,
    display_name: m.display_name,
    // A model travels as its still picture; the viewer shows it as a picture
    // and adds the caption below so the missing orbit is visible, not silent.
    type: m.type === 'model' ? 'image' : m.type,
    model_poster: m.type === 'model' ? true : undefined,
    caption: m.type === 'model' ? '3D model — orbit available online' : undefined,
    url: mediaUrlMap.get(m.id) || null,
  })).filter((m) => m.url);

  const localTopicMedia: Record<string, any[]> = {};
  Object.entries(topicMedia).forEach(([tid, list]) => { localTopicMedia[tid] = rewriteMedia(list); });

  const manifest = {
    version: 1,
    exported_at: new Date().toISOString(),
    title: course.title || 'Untitled',
    course: {
      id: course.id,
      title: course.title,
      description: (course as any).description || null,
      // Authoring column width so the offline viewer reproduces the exact
      // proportions the course was written in.
      authoredWidth: slideFormatWidth((course as any).slide_format),
    },
    canvas: {
      width: canvas.width,
      height: canvas.height,
      background_color: canvas.background_color ?? null,
      background_url: canvas.background_url ? (bgUrlMap.get(canvas.background_url) || null) : null,
      default_transition_ms: canvas.default_transition_ms ?? 1400,
    },
    // Text style presets, scoped per topic so the offline viewer matches the app.
    template_css: sanitizedTopics
      .map((t) => textTemplateCss(t.text_template, `[data-topic="${t.id}"]`))
      .filter(Boolean)
      .join('\n'),
    topics: sanitizedTopics.map((t) => ({
      id: t.id,
      title: t.title,
      text_template: t.text_template,
      // Sanitized above; inline asset URLs rewritten to bundle-local paths.
      content: rewriteInline(t.content),
    })),

    frames: frames.map((f: any) => ({
      id: f.id, topic_id: f.topic_id, x: f.x, y: f.y, zoom: f.zoom, rotation: f.rotation,
      width: f.width, height: f.height, order_index: f.order_index, hidden: !!f.hidden,
      parent_frame_id: f.parent_frame_id ?? null,
      background_color: f.background_color ?? null,
      opacity: typeof f.opacity === 'number' ? f.opacity : 1,
      transparent_card: !!f.transparent_card,
      background_url: f.background_url ? (bgUrlMap.get(f.background_url) || null) : null,
    })),
    subframes: subframes.map((s: any) => ({
      id: s.id, topic_id: s.topic_id, label: s.label, x: s.x, y: s.y, zoom: s.zoom, rotation: s.rotation,
      width: s.width, height: s.height,
    })),
    freeFrames: freeFrames.map((f: any) => ({
      id: f.id, label: f.label, x: f.x, y: f.y, zoom: f.zoom, rotation: f.rotation,
      width: f.width, height: f.height,
    })),
    steps: steps.map((s: any) => ({
      id: s.id, kind: s.kind, ref_id: s.ref_id, step_index: s.step_index, hidden: !!s.hidden,
    })),
    topicMedia: localTopicMedia,
    presenter: {
      spotlight_radius_px: watermark.spotlight_radius_px ?? 220,
      spotlight_dim_opacity: watermark.spotlight_dim_opacity ?? 0.85,
    },
    watermark: {
      enabled: includeWatermark ? (watermark.enabled_existing ?? false) : false,
      caption: watermark.caption_text ?? '',
      opacity: watermark.opacity ?? 0.15,
      logo_url: watermarkLogoUrl
        ? (inlineUrlMap.get(watermarkLogoUrl) || (watermarkLogoUrl.startsWith('data:') ? watermarkLogoUrl : null))
        : null,
    },

  };

  const safeTitle = (course.title || 'Untitled').replace(/[<>&"']/g, '');
  const manifestJson = JSON.stringify(manifest);
  // Inline the manifest into the template. The template contains the marker
  // `/*__MANIFEST_JSON__*/{...}` — we swap the placeholder object literal for
  // the real manifest so the resulting HTML is fully self-contained.
  const injected = template
    .replace(/__TITLE__/g, safeTitle)
    .replace(/\/\*__MANIFEST_JSON__\*\/[^;]+;/, `/*__MANIFEST_JSON__*/${manifestJson};`);

  zip.file('index.html', injected);
  zip.file('README.txt',
    `Offline Canvas Bundle — ${course.title}\n` +
    `Exported: ${new Date().toISOString()}\n\n` +
    `To view offline:\n` +
    `1. Unzip this archive.\n` +
    `2. Open index.html in any modern browser.\n` +
    `3. Use arrow keys, click Next/Prev, or swipe on touch devices.\n` +
    `   Click any media thumbnail to enlarge. Press F or ⛶ for fullscreen.\n`
  );

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 3 } });
  saveAs(blob, `${slugify(course.title)}-offline.zip`);
  emit({ phase: 'done', loaded: 1, total: 1, message: 'Bundle ready' });
}
