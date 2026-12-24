import { useState, useMemo, useRef } from 'react';
import { useSentenceMediaLinks } from '@/hooks/useSentenceMediaLinks';
import { MediaItem } from '@/hooks/useMedia';
import { cn } from '@/lib/utils';
import { Link as LinkIcon, X, Search, AlertTriangle, ArrowRight, Image as ImageIcon } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { matchesSearch, SearchMode } from '@/lib/searchUtils';
import { SearchModeToggle } from '@/components/ui/search-mode-toggle';
import { classifyDrift, parseSentences, type LinkDrift } from '@/lib/podcast/sentences';
import { useToastContext } from '@/hooks/useToast.tsx';

interface SentenceMediaLinkerProps {
  topicId: string;
  content: string;
  mediaItems: MediaItem[];
  attachedMedia: MediaItem[];
  /** Reported upward so the tab header can show a review chip. */
  onDriftChange?: (count: number) => void;
}

const DRIFT_LABEL: Record<Exclude<LinkDrift['state'], 'ok'>, string> = {
  moved: 'Sentence moved',
  changed: 'Sentence text changed',
  orphaned: 'Sentence no longer exists',
};

export function SentenceMediaLinker({
  topicId,
  content,
  mediaItems,
  attachedMedia,
  onDriftChange,
}: SentenceMediaLinkerProps) {
  const { links, addLink, removeLink } = useSentenceMediaLinks(topicId);
  const { addToast } = useToastContext();
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  // Bulk linking: a slide usually stays on screen for several lines, so one
  // pick should be able to cover a whole range of sentences.
  const [selected, setSelected] = useState<number[]>([]);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const lastClickedRef = useRef<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<SearchMode>('partial');

  const sentences = useMemo(() => parseSentences(content), [content]);

  const mediaById = useMemo(() => {
    const map = new Map<string, MediaItem>();
    mediaItems.forEach((m) => map.set(m.id, m));
    return map;
  }, [mediaItems]);

  const linkByIndex = useMemo(() => {
    const map = new Map<number, typeof links[number]>();
    links.forEach((l) => map.set(l.sentence_index, l));
    return map;
  }, [links]);

  // Pure, in-memory. One pass over sentences + one map lookup per link.
  const drift = useMemo(() => classifyDrift(sentences, links), [sentences, links]);
  const driftByIndex = useMemo(() => {
    const map = new Map<number, LinkDrift>();
    drift.forEach((d) => { if (d.state !== 'ok') map.set(d.index, d); });
    return map;
  }, [drift]);
  const driftCount = driftByIndex.size;

  // Report upward without an effect loop: a render-time notify would fight
  // React's rules, so keep it in a memo-guarded effect-free callback.
  const lastReported = useMemo(() => ({ n: -1 }), []);
  if (onDriftChange && lastReported.n !== driftCount) {
    lastReported.n = driftCount;
    queueMicrotask(() => onDriftChange(driftCount));
  }

  // Links whose sentence index is past the end of the script have no row to
  // render against, so they get their own review list.
  const orphaned = drift.filter((d) => d.state === 'orphaned');

  // Podcast excludes 3D models end to end: they need orbiting to be worth
  // anything and there is no pointer to orbit with during playback.
  const pool = (attachedMedia.length > 0 ? attachedMedia : mediaItems.filter((m) => m.type === 'image'))
    .filter((m) => m.type !== 'model');
  const filteredMedia = useMemo(() => {
    if (!searchQuery) return pool.slice(0, 60);
    return pool
      .filter((m) => matchesSearch(searchQuery, { mode: searchMode, fields: [m.display_name, m.name, ...(m.tags || [])] }))
      .slice(0, 60);
  }, [pool, searchQuery, searchMode]);

  const handleLink = async (index: number, mediaId: string) => {
    try {
      await addLink(mediaId, index, sentences[index] ?? '');
      setOpenIndex(null);
    } catch {
      addToast('Not saved — the media cue could not be linked', 'error');
    }
  };

  const handleUnlink = async (index: number) => {
    try {
      await removeLink(index);
    } catch {
      addToast('Not saved — the media cue could not be removed', 'error');
    }
  };

  /** Explicit editorial action: move a link to the sentence it now matches. */
  const handleRelink = async (from: number, to: number) => {
    const link = linkByIndex.get(from);
    if (!link) return;
    try {
      await addLink(link.media_id, to, sentences[to] ?? '');
      await removeLink(from);
      addToast(`Cue moved to sentence ${to + 1}`, 'success');
    } catch {
      addToast('Not saved — the cue was not moved', 'error');
    }
  };

  /** Accept the current wording for a link that stays where it is. */
  const handleAcceptText = async (index: number) => {
    const link = linkByIndex.get(index);
    if (!link) return;
    try {
      await addLink(link.media_id, index, sentences[index] ?? '');
      addToast('Snapshot updated', 'success');
    } catch {
      addToast('Not saved — the snapshot was not updated', 'error');
    }
  };

  const toggleRow = (index: number, range: boolean) => {
    setSelected((prev) => {
      const anchor = lastClickedRef.current;
      if (range && anchor !== null) {
        const [a, b] = anchor < index ? [anchor, index] : [index, anchor];
        const span = Array.from({ length: b - a + 1 }, (_, i) => a + i);
        return Array.from(new Set([...prev, ...span])).sort((x, y) => x - y);
      }
      lastClickedRef.current = index;
      return prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index].sort((x, y) => x - y);
    });
  };

  /** One pick, many sentences. Reports honestly when only part of it landed. */
  const handleBulkLink = async (mediaId: string) => {
    const targets = [...selected].sort((a, b) => a - b);
    if (!targets.length) return;
    setBulkBusy(true);
    let done = 0;
    for (const index of targets) {
      try {
        await addLink(mediaId, index, sentences[index] ?? '');
        done += 1;
      } catch {
        /* counted below */
      }
    }
    setBulkBusy(false);
    setBulkOpen(false);
    if (done === targets.length) {
      addToast(`Linked ${done} sentence${done === 1 ? '' : 's'}`, 'success');
      setSelected([]);
    } else {
      addToast(`Only ${done} of ${targets.length} sentences were linked — the rest were not saved`, 'error');
    }
  };

  const handleBulkUnlink = async () => {
    const targets = [...selected].sort((a, b) => a - b).filter((i) => linkByIndex.has(i));
    if (!targets.length) { setSelected([]); return; }
    setBulkBusy(true);
    let done = 0;
    for (const index of targets) {
      try {
        await removeLink(index);
        done += 1;
      } catch {
        /* counted below */
      }
    }
    setBulkBusy(false);
    if (done === targets.length) {
      addToast(`Removed ${done} cue${done === 1 ? '' : 's'}`, 'success');
      setSelected([]);
    } else {
      addToast(`Only ${done} of ${targets.length} cues were removed — the rest were not saved`, 'error');
    }
  };

  const renderPicker = (index: number) => (
    <PopoverContent align="end" className="w-[min(320px,calc(100vw-2rem))] p-3">
      <div className="flex items-center gap-2 mb-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search media…"
            className="w-full pl-8 pr-2 py-1.5 rounded-md bg-background border border-border/60 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>
        <SearchModeToggle mode={searchMode} onModeChange={setSearchMode} />
      </div>
      <div className="grid grid-cols-4 gap-2 max-h-[220px] overflow-y-auto scrollbar-thin">
        {filteredMedia.map((media) => (
          <button
            key={media.id}
            type="button"
            onClick={() => (index < 0 ? handleBulkLink(media.id) : handleLink(index, media.id))}
            className={cn(
              'aspect-square rounded overflow-hidden border-2 transition-transform hover:scale-105',
              index >= 0 && linkByIndex.get(index)?.media_id === media.id ? 'border-primary' : 'border-transparent',
            )}
            title={media.display_name}
          >
            {media.type === 'image' ? (
              <img src={media.url} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
            ) : (
              <video src={media.url} className="w-full h-full object-cover" />
            )}
          </button>
        ))}
        {filteredMedia.length === 0 && (
          <p className="col-span-4 text-xs text-muted-foreground py-4 text-center">No media matches.</p>
        )}
      </div>
    </PopoverContent>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <LinkIcon className="h-4 w-4 text-primary" />
          Media cues
        </h3>
        <span className="text-xs text-muted-foreground">
          {sentences.length} sentence{sentences.length === 1 ? '' : 's'} · {links.length} linked
        </span>
        {driftCount > 0 && (
          <span className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-500/10 text-amber-600 border border-amber-500/30">
            <AlertTriangle className="h-3 w-3" />
            {driftCount} cue{driftCount === 1 ? '' : 's'} need review
          </span>
        )}
      </div>

      {sentences.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              className="h-3.5 w-3.5 accent-current"
              checked={selected.length === sentences.length && sentences.length > 0}
              onChange={(e) => setSelected(e.target.checked ? sentences.map((_, i) => i) : [])}
            />
            Select all
          </label>
          <span>Tick lines, or shift-click to take a range, then link one image to all of them.</span>
        </div>
      )}

      {selected.length > 0 && (
        <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 backdrop-blur">
          <span className="text-xs font-medium">{selected.length} sentence{selected.length === 1 ? '' : 's'} selected</span>
          <Popover open={bulkOpen} onOpenChange={setBulkOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                disabled={bulkBusy}
                className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1 text-xs text-primary-foreground disabled:opacity-50"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Link {selected.length} sentence{selected.length === 1 ? '' : 's'} to…
              </button>
            </PopoverTrigger>
            {renderPicker(-1)}
          </Popover>
          <button
            type="button"
            disabled={bulkBusy}
            onClick={handleBulkUnlink}
            className="rounded bg-background/70 px-2.5 py-1 text-xs hover:bg-background disabled:opacity-50"
          >
            Unlink selected
          </button>
          <button type="button" onClick={() => setSelected([])} className="ml-auto text-xs underline underline-offset-2">
            Clear selection
          </button>
        </div>
      )}

      {driftCount > 0 && (
        <p className="text-xs text-amber-600/90">
          The script changed after these cues were linked. Nothing is moved automatically — review each one below.
        </p>
      )}

      <div className="space-y-1.5">
        {sentences.map((sentence, idx) => {
          const link = linkByIndex.get(idx);
          const media = link ? mediaById.get(link.media_id) : undefined;
          const d = driftByIndex.get(idx);

          return (
            <div
              key={idx}
              className={cn(
                'flex items-start gap-2 p-2 rounded-lg border text-sm transition-colors',
                d ? 'border-amber-500/40 bg-amber-500/5' : 'border-border/40 hover:bg-muted/40',
                selected.includes(idx) && 'ring-1 ring-primary/50 bg-primary/5',
              )}
            >
              <input
                type="checkbox"
                className="mt-1.5 h-3.5 w-3.5 flex-shrink-0 accent-current cursor-pointer"
                aria-label={`Select sentence ${idx + 1}`}
                checked={selected.includes(idx)}
                onClick={(e) => { e.preventDefault(); toggleRow(idx, e.shiftKey); }}
                onChange={() => { /* handled on click so shift-range works */ }}
              />
              <span className="text-[11px] text-muted-foreground w-6 flex-shrink-0 pt-1 tabular-nums">{idx + 1}.</span>
              <div className="flex-1 min-w-0">
                <p className="leading-snug">{sentence}</p>
                {d && (
                  <div className="mt-1 space-y-1">
                    <p className="text-[11px] text-amber-600">
                      {DRIFT_LABEL[d.state as Exclude<LinkDrift['state'], 'ok'>]} · was: “{d.storedText}”
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {d.state === 'moved' && d.suggestedIndex !== null && (
                        <button
                          type="button"
                          onClick={() => handleRelink(idx, d.suggestedIndex as number)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-primary/10 text-primary text-[11px] hover:bg-primary/20"
                        >
                          <ArrowRight className="h-3 w-3" />
                          {linkByIndex.has(d.suggestedIndex as number) ? 'Replace cue at' : 'Relink to'} sentence {(d.suggestedIndex as number) + 1}

                        </button>
                      )}
                      {d.state === 'changed' && (
                        <button
                          type="button"
                          onClick={() => handleAcceptText(idx)}
                          className="px-2 py-1 rounded bg-muted text-[11px] hover:bg-muted/70"
                        >
                          Keep here, update snapshot
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleUnlink(idx)}
                        className="px-2 py-1 rounded bg-muted text-[11px] hover:bg-muted/70"
                      >
                        Unlink
                      </button>
                      {d.ambiguous && (
                        <span className="text-[11px] text-muted-foreground">
                          That wording appears at sentences {d.candidateIndices.map((i) => i + 1).join(', ')} — nearest suggested, choose deliberately.
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1 flex-shrink-0">
                <Popover open={openIndex === idx} onOpenChange={(o) => setOpenIndex(o ? idx : null)}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className={cn(
                        'h-9 w-9 rounded border flex items-center justify-center overflow-hidden',
                        media ? 'border-border/60' : 'border-dashed border-muted-foreground/30 hover:border-primary/50',
                      )}
                      title={media ? `Linked: ${media.display_name}` : 'Link media to this sentence'}
                    >
                      {media ? (
                        media.type === 'image' ? (
                          <img src={media.url} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                        ) : (
                          <video src={media.url} className="h-full w-full object-cover" />
                        )
                      ) : (
                        <ImageIcon className="h-4 w-4 text-muted-foreground/60" />
                      )}
                    </button>
                  </PopoverTrigger>
                  {renderPicker(idx)}
                </Popover>
                {link && (
                  <button
                    type="button"
                    onClick={() => handleUnlink(idx)}
                    className="p-1 rounded hover:bg-destructive/15"
                    title="Remove link"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {sentences.length === 0 && (
          <p className="text-xs text-muted-foreground">Write the narration first — cues attach to sentences.</p>
        )}
      </div>

      {orphaned.length > 0 && (
        <div className="p-2 rounded-lg border border-amber-500/40 bg-amber-500/5 space-y-2">
          <p className="text-[11px] font-medium text-amber-600">
            {orphaned.length} cue{orphaned.length === 1 ? '' : 's'} point past the end of the script
          </p>
          {orphaned.map((d) => (
            <div key={d.index} className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="text-muted-foreground">Sentence {d.index + 1} · was: “{d.storedText}”</span>
              {d.suggestedIndex !== null && (
                <button
                  type="button"
                  onClick={() => handleRelink(d.index, d.suggestedIndex as number)}
                  className="px-2 py-1 rounded bg-primary/10 text-primary hover:bg-primary/20"
                >
                  {linkByIndex.has(d.suggestedIndex) ? 'Replace cue at' : 'Relink to'} sentence {d.suggestedIndex + 1}
                </button>

              )}
              <button
                type="button"
                onClick={() => handleUnlink(d.index)}
                className="px-2 py-1 rounded bg-muted hover:bg-muted/70"
              >
                Unlink
              </button>
              {d.ambiguous && (
                <span className="text-muted-foreground">
                  Matches sentences {d.candidateIndices.map((i) => i + 1).join(', ')} — choose deliberately.
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
