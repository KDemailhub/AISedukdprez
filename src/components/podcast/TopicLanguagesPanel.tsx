import { useCallback, useEffect, useMemo, useState } from 'react';
import { Languages, Loader2, Check, AlertTriangle, Sparkles, ClipboardPaste, Trash2, ChevronDown, Download, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { parseSentences } from '@/lib/podcast/sentences';
import {
  TARGET_LANGUAGES,
  TranslatorAvailability,
  TranslationStatus,
  fingerprintSentences,
  isHumanReviewed,
  languageBase,
  realign,
  translationState,
  translatorAvailability,
} from '@/lib/podcast/translation';
import { autoTranslate, useTopicTranslations } from '@/hooks/useTopicTranslations';
import { isWriteRejected } from '@/lib/db/write';

interface Props {
  topicId: string;
  /** The English narration script exactly as the viewer will hear it. */
  content: string;
  canEdit: boolean;
}

const STATUS_STYLE: Record<TranslationStatus, { label: string; cls: string }> = {
  ready: { label: 'Ready', cls: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30' },
  draft: { label: 'Draft', cls: 'bg-amber-500/10 text-amber-600 border-amber-500/30' },
  stale: { label: 'Needs review', cls: 'bg-amber-500/10 text-amber-600 border-amber-500/30' },
  failed: { label: 'Failed', cls: 'bg-destructive/10 text-destructive border-destructive/30' },
  none: { label: 'Not added', cls: 'bg-muted text-muted-foreground border-border/60' },
};

const AVAIL_TEXT: Record<TranslatorAvailability, string> = {
  unsupported: 'This browser cannot translate on-device — use Chrome or Edge 138+, or paste the text in.',
  unavailable: 'This device cannot translate into this language. Paste a translation instead.',
  downloadable: 'Language pack not installed yet.',
  downloading: 'Language pack downloading…',
  available: 'Ready to translate on this device.',
};

/**
 * Author-side language preparation for one topic.
 *
 * Translations are stored as one line per English line. That is not cosmetic:
 * `sentence_media_links.sentence_index` points at positions in the English
 * sentence array, so a translation with a different number of lines would show
 * the wrong picture. Everything here refuses to save a mismatched count, and
 * the automatic path translates one sentence at a time so the mapping holds by
 * construction.
 */
export function TopicLanguagesPanel({ topicId, content, canEdit }: Props) {
  const source = useMemo(() => parseSentences(content), [content]);
  const fingerprint = useMemo(() => fingerprintSentences(source), [source]);
  const { find, save, remove } = useTopicTranslations(useMemo(() => [topicId], [topicId]));

  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [download, setDownload] = useState<{ code: string; pct: number } | null>(null);
  const [avail, setAvail] = useState<Record<string, TranslatorAvailability>>({});
  const [drafts, setDrafts] = useState<Record<string, { sentences: string[]; human_edited: boolean[] }>>({});
  const [pasteOpen, setPasteOpen] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState('');

  // Real availability per language on THIS device. Checked, never assumed.
  const refreshAvailability = useCallback(async () => {
    const next: Record<string, TranslatorAvailability> = {};
    for (const lang of TARGET_LANGUAGES) {
      next[lang.code] = await translatorAvailability(lang.base);
    }
    setAvail(next);
  }, []);

  useEffect(() => { void refreshAvailability(); }, [refreshAvailability]);

  const stateFor = (code: string) => {
    const row = find(topicId, code);
    return { row, state: translationState(row, fingerprint, source.length) };
  };

  const linesFor = (code: string) => {
    if (drafts[code]) return drafts[code];
    return realign(find(topicId, code), source.length);
  };

  const setLine = (code: string, i: number, value: string) => {
    setDrafts((prev) => {
      const base = prev[code] ?? linesFor(code);
      const sentences = [...base.sentences];
      const human = [...base.human_edited];
      sentences[i] = value;
      human[i] = true; // this one line is now human work — the others are not
      return { ...prev, [code]: { sentences, human_edited: human } };
    });
  };

  const persist = async (
    code: string,
    lines: string[],
    human: boolean[],
    status: 'draft' | 'ready' | 'failed',
    provider?: string,
  ) => {
    if (lines.length !== source.length) {
      toast.error(`This translation has ${lines.length} lines but the script has ${source.length}. Nothing was saved.`);
      return false;
    }
    try {
      await save({
        topic_id: topicId,
        language: code,
        sentences: lines,
        human_edited: human,
        source_fingerprint: fingerprint,
        source_sentence_count: source.length,
        status,
        provider: provider ?? find(topicId, code)?.provider ?? 'manual',
      });
      setDrafts((p) => { const n = { ...p }; delete n[code]; return n; });
      return true;
    } catch (err) {
      toast.error(isWriteRejected(err) ? err.message : `Could not save ${code}.`);
      return false;
    }
  };

  const enableLanguage = async (code: string, base: string) => {
    setBusy(code);
    setDownload({ code, pct: 0 });
    try {
      const { createTranslator } = await import('@/lib/podcast/translation');
      const t = await createTranslator(base, (pct) => setDownload({ code, pct }));
      t.destroy?.();
      await refreshAvailability();
      toast.success('Language pack installed on this device.');
    } catch (err: any) {
      toast.error(err?.message || 'The language pack could not be installed.');
    } finally {
      setBusy(null);
      setDownload(null);
    }
  };

  const runAuto = async (code: string) => {
    if (source.length === 0) {
      toast.error('Write the narration script first — there is nothing to translate yet.');
      return;
    }
    setBusy(code);
    setProgress({ done: 0, total: source.length });
    try {
      const res = await autoTranslate(source, code, {
        onProgress: (done, total) => setProgress({ done, total }),
      });
      const human = res.sentences.map(() => false); // machine output, nothing reviewed yet
      setDrafts((p) => ({ ...p, [code]: { sentences: res.sentences, human_edited: human } }));
      await persist(code, res.sentences, human, 'draft', res.provider);
      setOpen(code);
      toast.success('Filled in. Read it through, then mark it ready.');
    } catch (err: any) {
      // A failure is recorded so the readiness view can show it and retry it.
      const existing = find(topicId, code);
      if (existing) {
        await persist(code, realign(existing, source.length).sentences, realign(existing, source.length).human_edited, 'failed');
      }
      toast.error(err?.message || 'Automatic translation is not available right now — you can paste the text instead.');
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  /**
   * Pasted text is split by the SAME splitter, with the language's own locale
   * rule (Hindi's danda). No second implementation of sentence splitting.
   */
  const pasteLines = (code: string) => {
    const locale = languageBase(code);
    const byLine = pasteText.split('\n').map((l) => l.trim()).filter(Boolean);
    if (byLine.length === source.length) return byLine;
    return parseSentences(pasteText, locale);
  };

  const applyPaste = async (code: string) => {
    const lines = pasteLines(code);
    if (lines.length !== source.length) {
      toast.error(`This splits into ${lines.length} sentences but the script has ${source.length}. Nothing was saved.`);
      return;
    }
    // Pasted text is a person's own translation: reviewed by definition.
    if (await persist(code, lines, lines.map(() => true), 'draft')) {
      setPasteOpen(null);
      setPasteText('');
      setOpen(code);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2">
        <Languages className="h-4 w-4 text-primary mt-0.5 shrink-0" />
        <div className="text-xs text-muted-foreground">
          Prepare French, Russian and Hindi once here, on this device. Listeners only ever see languages marked{' '}
          <strong>Ready</strong> — nothing is translated while someone is listening.
          {source.length > 0 && <> This script has <strong>{source.length}</strong> sentences.</>}
        </div>
      </div>

      {source.length === 0 && (
        <p className="text-xs text-muted-foreground">Add the narration script first, then languages can be prepared.</p>
      )}

      <div className="space-y-2">
        {TARGET_LANGUAGES.map((lang) => {
          const { row, state } = stateFor(lang.code);
          const style = STATUS_STYLE[state];
          const pack = avail[lang.code];
          const draft = linesFor(lang.code);
          const filled = draft.sentences.filter((l) => l && l.trim()).length;
          const isOpen = open === lang.code;
          const reviewed = isHumanReviewed(row);
          const canAuto = pack === 'available';

          return (
            <div key={lang.code} className="rounded-lg border border-border/60 bg-background/60">
              <div className="flex flex-wrap items-center gap-2 p-2 sm:p-3">
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : lang.code)}
                  className="flex items-center gap-2 min-w-0 flex-1 text-left min-h-[40px]"
                >
                  <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', isOpen && 'rotate-180')} />
                  <span className="text-sm font-medium truncate">{lang.label}</span>
                  <span className={cn('px-1.5 py-0.5 rounded border text-[11px] font-medium shrink-0', style.cls)}>
                    {style.label}
                  </span>
                  {state !== 'none' && (
                    <span className="text-[11px] text-muted-foreground shrink-0">{filled}/{source.length}</span>
                  )}
                  {row && (
                    <span className="text-[11px] text-muted-foreground shrink-0 hidden sm:inline">
                      {reviewed ? 'human-reviewed' : 'machine translation'}
                    </span>
                  )}
                </button>

                {canEdit && (
                  <div className="flex items-center gap-1.5">
                    {!canAuto && (pack === 'downloadable' || pack === 'downloading') && (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => enableLanguage(lang.code, lang.base)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs bg-muted hover:bg-muted/70 disabled:opacity-50 min-h-[36px]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Enable</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy !== null || source.length === 0 || !canAuto}
                      onClick={() => runAuto(lang.code)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs bg-muted hover:bg-muted/70 disabled:opacity-50 min-h-[36px]"
                      title={canAuto ? 'Translate on this device' : AVAIL_TEXT[pack ?? 'unsupported']}
                    >
                      {busy === lang.code && progress ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                      <span className="hidden sm:inline">Translate</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setPasteOpen(pasteOpen === lang.code ? null : lang.code); setPasteText(''); }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs bg-muted hover:bg-muted/70 min-h-[36px]"
                      title="Paste a translation"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Paste</span>
                    </button>
                    {row && (
                      <button
                        type="button"
                        onClick={async () => {
                          try { await remove(topicId, lang.code); toast.success('Removed.'); }
                          catch (err) { toast.error(isWriteRejected(err) ? err.message : 'Could not remove it.'); }
                        }}
                        className="inline-flex items-center px-2 py-1.5 rounded-md text-xs text-destructive hover:bg-destructive/10 min-h-[36px]"
                        title="Remove this language"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="px-3 pb-2 text-[11px] text-muted-foreground">{AVAIL_TEXT[pack ?? 'unsupported']}</div>

              {download?.code === lang.code && (
                <div className="px-3 pb-2 text-[11px] text-muted-foreground">
                  Downloading language pack — {download.pct}%
                </div>
              )}

              {busy === lang.code && progress && (
                <div className="px-3 pb-2 text-[11px] text-muted-foreground">
                  Translating sentence {Math.min(progress.done + 1, progress.total)} of {progress.total}…
                </div>
              )}

              {state === 'stale' && (
                <div className="px-3 pb-2 flex items-start gap-1.5 text-[11px] text-amber-600">
                  <AlertTriangle className="h-3.5 w-3.5 mt-px shrink-0" />
                  The English script changed since this was prepared. Listeners are told this language is being updated
                  and hear English meanwhile, until you check it and mark it ready again.
                </div>
              )}

              {state === 'failed' && (
                <div className="px-3 pb-2 flex items-start gap-1.5 text-[11px] text-destructive">
                  <XCircle className="h-3.5 w-3.5 mt-px shrink-0" />
                  The last automatic translation did not finish. Press Translate to try again, or paste the text.
                </div>
              )}

              {pasteOpen === lang.code && canEdit && (
                <div className="px-3 pb-3 space-y-2">
                  <textarea
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    rows={6}
                    placeholder={`Paste the whole translation, or ${source.length} lines — one per sentence.`}
                    className="w-full rounded-md border border-border/60 bg-background p-2 text-sm"
                  />
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => applyPaste(lang.code)} className="px-3 py-1.5 rounded-md text-xs bg-primary text-primary-foreground min-h-[36px]">
                      Use this text
                    </button>
                    <span className="text-[11px] text-muted-foreground">
                      {pasteText.trim() ? `${pasteLines(lang.code).length}/${source.length} sentences` : `${source.length} sentences needed`}
                    </span>
                  </div>
                </div>
              )}

              {isOpen && (
                <div className="border-t border-border/60 p-2 sm:p-3 space-y-2 max-h-[50vh] overflow-y-auto">
                  {source.map((s, i) => (
                    <div key={i} className="grid gap-1 sm:grid-cols-2">
                      <p className="text-xs text-muted-foreground leading-relaxed">{i + 1}. {s}</p>
                      <textarea
                        value={draft.sentences[i] ?? ''}
                        disabled={!canEdit}
                        onChange={(e) => setLine(lang.code, i, e.target.value)}
                        rows={2}
                        placeholder="—"
                        className="w-full rounded-md border border-border/60 bg-background p-2 text-sm"
                      />
                    </div>
                  ))}
                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => persist(lang.code, draft.sentences, draft.human_edited, 'draft')}
                        className="px-3 py-1.5 rounded-md text-xs bg-muted hover:bg-muted/70 min-h-[36px]"
                      >
                        Save draft
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (draft.sentences.some((x) => !x || !x.trim())) {
                            toast.error('Every sentence needs text before this language can go live.');
                            return;
                          }
                          if (await persist(lang.code, draft.sentences, draft.human_edited, 'ready')) {
                            toast.success('Live for listeners.');
                          }
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs bg-primary text-primary-foreground min-h-[36px]"
                      >
                        <Check className="h-3.5 w-3.5" /> Mark ready
                      </button>
                      {!reviewed && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (await persist(lang.code, draft.sentences, draft.sentences.map(() => true), row?.status ?? 'draft')) {
                              toast.success('Marked as checked by a person.');
                            }
                          }}
                          className="px-3 py-1.5 rounded-md text-xs bg-muted hover:bg-muted/70 min-h-[36px]"
                          title="Only press this once you have read every line"
                        >
                          I have reviewed this translation
                        </button>
                      )}
                    </div>
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    {reviewed
                      ? 'Listeners see this as checked by a person.'
                      : 'Listeners are told this is a machine translation until every line has been reviewed.'}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
