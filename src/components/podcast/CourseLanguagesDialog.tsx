import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Languages, AlertTriangle, Play, Loader2, Square, Check } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { parseSentences } from '@/lib/podcast/sentences';
import {
  TARGET_LANGUAGES,
  TranslationStatus,
  TranslatorAvailability,
  createTranslator,
  fingerprintSentences,
  browserTranslate,
  translationState,
  translatorAvailability,
} from '@/lib/podcast/translation';
import { useTopicTranslations } from '@/hooks/useTopicTranslations';
import { isWriteRejected } from '@/lib/db/write';

interface TopicLike {
  id: string;
  title: string;
  podcast_mode?: boolean;
  podcast_script?: string | null;
  content?: string | null;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  courseTitle: string;
  topics: TopicLike[];
  canEdit?: boolean;
  /** Jump into a topic's editor (Languages pane) to work on it. */
  onOpenTopic?: (topicId: string) => void;
}

const DOT: Record<TranslationStatus, string> = {
  ready: 'bg-emerald-500',
  draft: 'bg-amber-400',
  stale: 'bg-amber-400',
  failed: 'bg-destructive',
  none: 'bg-muted-foreground/25',
};

/**
 * Course-level "Prepare languages": readiness per language, a resumable
 * backfill that translates every topic that is not already current, and a
 * per-topic grid to jump into anything that needs attention.
 *
 * Readiness counts ONLY topics that have a narration script — topics with no
 * script are reported separately so the numbers never look like a gap.
 */
export function CourseLanguagesDialog({ open, onOpenChange, courseTitle, topics, canEdit = true, onOpenTopic }: Props) {
  const scriptOf = (t: TopicLike) => t.podcast_script || t.content || '';

  const podcastTopics = useMemo(
    () => topics.filter((t) => t.podcast_mode && parseSentences(scriptOf(t)).length > 0),
    [topics],
  );
  const withoutScript = topics.length - podcastTopics.length;

  const ids = useMemo(() => podcastTopics.map((t) => t.id), [podcastTopics]);
  const { translations, find, save, refetch } = useTopicTranslations(ids);

  const [avail, setAvail] = useState<Record<string, TranslatorAvailability>>({});
  const [checking, setChecking] = useState(false);
  const [enabling, setEnabling] = useState<string | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ topic: number; topics: number; label: string } | null>(null);
  const cancelRef = useRef(false);
  // Languages ticked for one unattended run.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const multiRef = useRef(false);

  /** Real availability() on THIS device — never assumed, never substituted. */
  const checkAvailability = useCallback(async () => {
    setChecking(true);
    const next: Record<string, TranslatorAvailability> = {};
    for (const l of TARGET_LANGUAGES) next[l.code] = await translatorAvailability(l.base);
    setAvail(next);
    setChecking(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    void checkAvailability();
  }, [open, checkAvailability]);

  /** Explicit install — the only place a language pack download may start. */
  const enablePack = async (code: string, base: string) => {
    setEnabling(code);
    try {
      const t = await createTranslator(base, (pct) =>
        setProgress({ topic: 0, topics: 0, label: `Downloading language pack — ${pct}%` }),
      );
      t.destroy?.();
      await checkAvailability();
      toast.success('Language pack installed on this device.');
    } catch (err: any) {
      toast.error(err?.message || 'That language pack could not be installed on this device.');
    } finally {
      setEnabling(null);
      setProgress(null);
    }
  };

  const statusOf = useCallback(
    (t: TopicLike, code: string) => {
      const src = parseSentences(scriptOf(t));
      return translationState(find(t.id, code), fingerprintSentences(src), src.length);
    },
    [find],
  );

  /**
   * A draft is approvable only when it matches the English script it was made
   * from and has no blank lines — otherwise approving it would put gaps or an
   * out-of-date translation in front of listeners.
   */
  const approvable = useCallback(
    (t: TopicLike, code: string) => {
      if (statusOf(t, code) !== 'draft') return null;
      const src = parseSentences(scriptOf(t));
      const row = find(t.id, code);
      if (!row) return null;
      if (row.sentences.length !== src.length) return null;
      if (row.sentences.some((s) => !String(s || '').trim())) return null;
      return { row, src };
    },
    [statusOf, find],
  );

  const counts = useMemo(() => {
    const map: Record<string, { ready: number; stale: number; failed: number; pending: number; approvable: number }> = {};
    for (const l of TARGET_LANGUAGES) {
      let ready = 0, failed = 0, stale = 0, ok = 0;
      for (const t of podcastTopics) {
        const s = statusOf(t, l.code);
        if (s === 'ready') ready++;
        else if (s === 'failed') failed++;
        else if (s === 'stale') stale++;
        if (approvable(t, l.code)) ok++;
      }
      map[l.code] = { ready, failed, stale, pending: podcastTopics.length - ready - failed - stale, approvable: ok };
    }
    return map;
  }, [podcastTopics, statusOf, approvable, translations]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Approve every complete, current draft in one language at once. Stale,
   * failed, incomplete and missing topics are deliberately left alone and
   * reported, so "all ready" never means "we published blanks".
   */
  const markAllReady = async (code: string, label: string) => {
    const todo = podcastTopics
      .map((t) => ({ t, a: approvable(t, code) }))
      .filter((x) => x.a) as { t: TopicLike; a: { row: any; src: string[] } }[];
    if (todo.length === 0) {
      toast.error('Nothing to approve — the drafts are out of date, incomplete or already live.');
      return;
    }
    setRunning(code);
    let done = 0;
    try {
      for (const { t, a } of todo) {
        setProgress({ topic: done + 1, topics: todo.length, label: t.title });
        await save({
          topic_id: t.id,
          language: code,
          sentences: a.row.sentences,
          human_edited: a.row.human_edited ?? a.src.map(() => false),
          source_fingerprint: fingerprintSentences(a.src),
          source_sentence_count: a.src.length,
          status: 'ready',
          provider: a.row.provider ?? 'browser',
        });
        done++;
      }
      await refetch();
      toast.success(`${done} topic${done === 1 ? '' : 's'} now live for listeners in ${label}.`);
    } catch (err: any) {
      toast.error(isWriteRejected(err) ? err.message : err?.message || `Only ${done} could be approved — nothing else changed.`);
      await refetch();
    } finally {
      setRunning(null);
      setProgress(null);
    }
  };


  /** Resumable: the stored rows ARE the state, so closing this simply stops. */
  const runBackfill = async (code: string, base: string) => {
    const todo = podcastTopics.filter((t) => statusOf(t, code) !== 'ready');
    if (todo.length === 0) {
      toast.success('Every topic is already prepared in this language.');
      return;
    }
    // During a multi-language run, Stop must end the whole run, so the flag
    // is only cleared when a single language is started on its own.
    if (!multiRef.current) cancelRef.current = false;
    setRunning(code);
    let done = 0;
    let failures = 0;
    try {
      const translator = await createTranslator(base, (pct) =>
        setProgress({ topic: 0, topics: todo.length, label: `Downloading language pack — ${pct}%` }),
      );
      try {
        for (const t of todo) {
          if (cancelRef.current) break;
          setProgress({ topic: done + 1, topics: todo.length, label: t.title });
          const src = parseSentences(scriptOf(t));
          try {
            const lines = await browserTranslate(src, base, { translator });
            await save({
              topic_id: t.id,
              language: code,
              sentences: lines,
              human_edited: lines.map(() => false),
              source_fingerprint: fingerprintSentences(src),
              source_sentence_count: src.length,
              status: 'draft',
              provider: 'browser',
            });
          } catch (err) {
            failures++;
            if (isWriteRejected(err)) throw err;
            // Mark it failed so it shows red here and can be retried on its own.
            try {
              const previous = find(t.id, code);
              await save({
                topic_id: t.id,
                language: code,
                sentences: previous?.sentences ?? src.map(() => ''),
                human_edited: previous?.human_edited ?? src.map(() => false),
                source_fingerprint: previous?.source_fingerprint ?? '',
                source_sentence_count: src.length,
                status: 'failed',
                provider: 'browser',
              });
            } catch { /* bookkeeping only — never turns into a second error */ }
          }
          done++;
        }
      } finally {
        translator.destroy?.();
      }
      await refetch();
      toast.success(
        `${done} topic${done === 1 ? '' : 's'} translated${failures ? `, ${failures} failed — retry those` : ''}. Read them through and mark them ready.`,
      );
    } catch (err: any) {
      toast.error(isWriteRejected(err) ? err.message : err?.message || 'Translation stopped.');
    } finally {
      setRunning(null);
      setProgress(null);
    }
  };

  /**
   * Tick several languages and leave it running: each one is prepared in turn,
   * topic by topic, and Stop ends the whole run — not just the current language.
   */
  const runSelected = async () => {
    const queue = TARGET_LANGUAGES.filter((l) => selected.has(l.code) && avail[l.code] === 'available');
    if (queue.length === 0) {
      toast.error('Tick at least one language that is installed on this device.');
      return;
    }
    multiRef.current = true;
    for (const l of queue) {
      if (cancelRef.current) break;
      await runBackfill(l.code, l.base);
    }
    multiRef.current = false;
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) cancelRef.current = true; onOpenChange(o); }}>
      <DialogContent className="max-w-2xl max-h-[92dvh] sm:max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Languages className="h-4 w-4 text-primary" /> Prepare languages — {courseTitle}
          </DialogTitle>
        </DialogHeader>

        <p className="text-sm">
          <strong>{podcastTopics.length}</strong> topic{podcastTopics.length === 1 ? '' : 's'} with narration
          {withoutScript > 0 && <> · <span className="text-muted-foreground">{withoutScript} topic{withoutScript === 1 ? ' has' : 's have'} no script yet</span></>}
        </p>

        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {checking ? 'Checking this device…' : 'Checked on this device just now.'}
          </p>
          <button
            type="button"
            onClick={() => void checkAvailability()}
            disabled={checking}
            className="px-2.5 py-1.5 rounded-md text-xs bg-muted disabled:opacity-50 min-h-[36px]"
          >
            Check again
          </button>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2.5">
            <p className="text-xs text-muted-foreground">
              Tick the languages you want and prepare them all in one go — every topic, one language after another.
              Keep this window open until it finishes; it picks up where it left off if you close it.
            </p>
            {running ? (
              <button
                type="button"
                onClick={() => { cancelRef.current = true; }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs bg-muted min-h-[36px]"
              >
                <Square className="h-3.5 w-3.5" /> Stop
              </button>
            ) : (
              <button
                type="button"
                disabled={selected.size === 0 || enabling !== null}
                onClick={() => void runSelected()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs bg-primary text-primary-foreground disabled:opacity-50 min-h-[36px]"
              >
                <Play className="h-3.5 w-3.5" /> Prepare {selected.size || ''} selected
              </button>
            )}
          </div>
        )}

        <div className="space-y-2">
          {TARGET_LANGUAGES.map((l) => {
            const c = counts[l.code] ?? { ready: 0, stale: 0, pending: 0, failed: 0, approvable: 0 };
            const pack = avail[l.code];
            const busy = running === l.code;
            const packLabel =
              pack === 'available' ? 'Installed on this device'
                : pack === 'downloading' ? 'Language pack downloading…'
                : pack === 'downloadable' ? 'Language pack not installed yet'
                : pack === 'unsupported' ? 'This browser cannot translate — use Chrome or Edge 138+'
                : pack === 'unavailable' ? 'This device cannot translate to this language — paste a translation instead'
                : 'Checking…';
            return (
              <div key={l.code} className="rounded-lg border border-border/60 px-3 py-2.5 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  {canEdit && (
                    <input
                      type="checkbox"
                      aria-label={`Prepare ${l.label}`}
                      className="h-4 w-4 accent-primary"
                      disabled={pack !== 'available' || running !== null}
                      checked={selected.has(l.code)}
                      onChange={(e) =>
                        setSelected((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(l.code); else next.delete(l.code);
                          return next;
                        })
                      }
                    />
                  )}
                  <span className="text-sm font-medium min-w-[72px]">{l.label}</span>
                  <span className="text-xs text-muted-foreground flex-1 min-w-[180px]">
                    {c.ready} ready · {c.pending} not started
                    {c.stale > 0 && <> · <span className="text-amber-600">{c.stale} need review</span></>}
                    {c.failed > 0 && <> · <span className="text-destructive">{c.failed} failed</span></>}
                  </span>
                  {canEdit && pack === 'available' && (
                    busy ? (
                      <button
                        type="button"
                        onClick={() => { cancelRef.current = true; }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs bg-muted min-h-[36px]"
                      >
                        <Square className="h-3.5 w-3.5" /> Stop
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={running !== null || c.pending + c.failed + c.stale === 0}
                        onClick={() => runBackfill(l.code, l.base)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs bg-primary text-primary-foreground disabled:opacity-50 min-h-[36px]"
                      >
                        <Play className="h-3.5 w-3.5" /> Prepare all
                      </button>
                    )
                  )}
                  {/* Approve a whole language at once — only complete, current drafts. */}
                  {canEdit && c.approvable > 0 && (
                    <button
                      type="button"
                      disabled={running !== null || enabling !== null}
                      onClick={() => void markAllReady(l.code, l.label)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs bg-emerald-600 text-white disabled:opacity-50 min-h-[36px]"
                      title={`Make ${c.approvable} checked draft${c.approvable === 1 ? '' : 's'} available to listeners`}
                    >
                      <Check className="h-3.5 w-3.5" /> Mark {c.approvable} ready
                    </button>
                  )}
                  {canEdit && (pack === 'downloadable' || pack === 'downloading') && (
                    <button
                      type="button"
                      disabled={enabling !== null || running !== null}
                      onClick={() => void enablePack(l.code, l.base)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs bg-muted disabled:opacity-50 min-h-[36px]"
                    >
                      {enabling === l.code ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Enable
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground">{packLabel}</p>
              </div>
            );
          })}
        </div>

        {progress && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {progress.topic > 0 ? `Topic ${progress.topic} of ${progress.topics} — ` : ''}{progress.label}
          </p>
        )}

        <p className="text-xs text-muted-foreground">
          Green is live for listeners, amber is a draft or needs re-checking after the English script changed, red failed,
          grey not started. Select a topic to work on it.
        </p>

        {podcastTopics.length === 0 && (
          <p className="text-sm text-muted-foreground py-6 text-center">
            No podcast topics with a narration script in this course yet.
          </p>
        )}

        <div className="space-y-1.5">
          {podcastTopics.map((t) => {
            const src = parseSentences(scriptOf(t));
            const anyStale = TARGET_LANGUAGES.some((l) => statusOf(t, l.code) === 'stale');
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => { onOpenTopic?.(t.id); onOpenChange(false); }}
                className="w-full flex items-center gap-3 rounded-lg border border-border/60 bg-background/60 px-3 py-2.5 text-left hover:bg-muted/50 transition-colors min-h-[44px]"
              >
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-1.5 text-sm font-medium truncate">
                    {t.title}
                    {anyStale && <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />}
                  </span>
                  <span className="block text-[11px] text-muted-foreground">{src.length} sentences</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {TARGET_LANGUAGES.map((l) => {
                    const s = statusOf(t, l.code);
                    return (
                      <span
                        key={l.code}
                        title={`${l.label}: ${s === 'none' ? 'not added' : s === 'stale' ? 'needs review' : s}`}
                        className={cn('h-2.5 w-2.5 rounded-full', DOT[s])}
                      />
                    );
                  })}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-[11px] text-muted-foreground">
          {TARGET_LANGUAGES.map((l) => (
            <span key={l.code} className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-muted-foreground/40" />
              {l.label}
            </span>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
