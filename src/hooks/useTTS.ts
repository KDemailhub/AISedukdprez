import { useState, useRef, useCallback, useEffect } from 'react';
import { voicesForTag } from '@/lib/podcast/voiceMatch';
import { parseSentences } from '@/lib/podcast/sentences';

export interface TTSSettings {
  rate: number;       // 0.5 - 2
  pitch: number;      // 0 - 2
  volume: number;     // 0 - 1
  voiceIndex: number;
  language: string;   // 'en-US', 'ru-RU', 'fr-FR'
}

const DEFAULT_SETTINGS: TTSSettings = {
  rate: 1,
  pitch: 1,
  volume: 1,
  voiceIndex: 0,
  language: 'en-GB', // Default to English (UK)
};

/** Heuristic male-voice detection across the very inconsistent voice names
 *  shipped by Windows / macOS / Android / iOS. */
const MALE_HINTS = ['male', 'daniel', 'arthur', 'oliver', 'george', 'james', 'brian', 'ryan', 'thomas', 'guy', 'alex'];
const FEMALE_HINTS = ['female', 'serena', 'kate', 'martha', 'sonia', 'libby', 'hazel', 'fiona', 'karen', 'moira', 'samantha', 'stephanie'];

function isLikelyMale(v: SpeechSynthesisVoice) {
  const n = v.name.toLowerCase();
  if (FEMALE_HINTS.some((h) => n.includes(h))) return false;
  return MALE_HINTS.some((h) => n.includes(h));
}

/**
 * Mobile speech engines (iOS Safari, most Android browsers) behave differently
 * from desktop Chrome in two ways that broke podcast playback:
 *   1. `pause()` + `resume()` restarts the CURRENT utterance from its start,
 *      so the desktop keepalive heartbeat made narration repeat itself.
 *   2. They frequently fire no `boundary` events at all, so a progress-based
 *      watchdog mistakes a healthy long sentence for a stall and re-speaks it.
 * Everything gated on this flag exists for those two facts.
 */
export function isMobileSpeechEngine(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile Safari|SamsungBrowser/i.test(ua)) return true;
  // iPadOS reports a desktop UA but has a touch screen.
  return typeof (navigator as any).maxTouchPoints === 'number' && (navigator as any).maxTouchPoints > 1 && /Macintosh/.test(ua);
}

/** What the player should tell the viewer is happening right now. */
export type TTSStatus =
  | 'idle'
  | 'starting'
  | 'playing'
  | 'paused'
  | 'switching'
  | 'recovering'
  | 'finished'
  | 'unsupported'
  | 'error';

export function useTTS() {
  const [settings, setSettings] = useState<TTSSettings>(DEFAULT_SETTINGS);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [currentSentenceIndex, setCurrentSentenceIndex] = useState(-1);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [recovering, setRecovering] = useState(false);

  const mobileEngine = isMobileSpeechEngine();

  // Live mirrors so in-flight narration always uses the newest voice/speed.
  const settingsRef = useRef(settings);
  /**
   * Mirror of the voice-defining settings. `speak()` stamps this into
   * `lastVoiceKeyRef` so a caller that restarts narration itself (the podcast
   * player does, when switching to a prepared translation) does not also get
   * the automatic "voice changed" re-speak on top of it.
   */
  const voiceKeyRef = useRef('');
  const voicesRef = useRef(voices);
  useEffect(() => { settingsRef.current = settings; }, [settings]);
  useEffect(() => { voicesRef.current = voices; }, [voices]);




  const isSupported =
    typeof window !== 'undefined' &&
    typeof (window as any).speechSynthesis !== 'undefined' &&
    typeof (window as any).SpeechSynthesisUtterance !== 'undefined';
  
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const sentencesRef = useRef<string[]>([]);
  const onSentenceChangeRef = useRef<((index: number) => void) | null>(null);
  const onCompleteRef = useRef<(() => void) | null>(null);

  // Guards against stale events when switching topics quickly.
  const sessionRef = useRef(0);

  // --- Chrome speech-engine stall workaround -------------------------------
  // Chrome silently suspends synthesis after ~15s of a single utterance and
  // then never fires `onend`, which froze podcast playback until the user
  // interacted. A short pause/resume heartbeat keeps the engine alive, and a
  // per-utterance watchdog re-issues (once) or skips a sentence that never
  // produced a start/end event.
  const keepAliveRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const manualPauseRef = useRef(false);
  const retriedRef = useRef<number | null>(null);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recoveryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Bounded "the engine says it is still speaking" re-arms per sentence. */
  const graceRef = useRef(0);

  const clearWatchdog = useCallback(() => {
    if (watchdogRef.current) { clearTimeout(watchdogRef.current); watchdogRef.current = null; }
  }, []);

  const stopKeepAlive = useCallback(() => {
    if (keepAliveRef.current) { clearInterval(keepAliveRef.current); keepAliveRef.current = null; }
    if (resumeTimerRef.current) { clearTimeout(resumeTimerRef.current); resumeTimerRef.current = null; }
    if (recoveryTimerRef.current) { clearTimeout(recoveryTimerRef.current); recoveryTimerRef.current = null; }
  }, []);

  const startKeepAlive = useCallback(() => {
    // MOBILE: never. pause()/resume() restarts the current sentence on mobile
    // engines, which is exactly the "it says it again" bug.
    if (mobileEngine) return;
    if (keepAliveRef.current) return;
    keepAliveRef.current = setInterval(() => {
      if (manualPauseRef.current) return;
      try {
        if (speechSynthesis.speaking && !speechSynthesis.paused && !resumeTimerRef.current) {
          speechSynthesis.pause();
          // Chrome needs a short task boundary here. An immediate pause/resume
          // is commonly coalesced and does not wake a stalled speech service.
          resumeTimerRef.current = setTimeout(() => {
            resumeTimerRef.current = null;
            if (!manualPauseRef.current) speechSynthesis.resume();
          }, 75);
        }
      } catch {/* engine unavailable — the watchdog handles recovery */}
    }, 9000);
  }, []);

  useEffect(() => () => { stopKeepAlive(); clearWatchdog(); }, [stopKeepAlive, clearWatchdog]);

  // Load available voices.
  // The Web Speech API can only use voices installed on the viewer's device,
  // so we pick the closest match to "UK English, male" and fall back sensibly.
  const autoPickedRef = useRef(false);
  useEffect(() => {
    if (!isSupported) {
      setError('Narration is not available on this device.');
      return;
    }

    const loadVoices = () => {
      const availableVoices = speechSynthesis.getVoices();
      if (availableVoices.length === 0) return;
      setVoices(availableVoices);

      if (autoPickedRef.current) return;
      autoPickedRef.current = true;

      // `voiceIndex` indexes the language-filtered list (see getVoicesForLanguage),
      // so resolve the default within that same list.
      const langList = availableVoices.filter(v => v.lang.startsWith('en'));
      const gb = langList.filter(v => v.lang.replace('_', '-').startsWith('en-GB'));
      const preferred =
        gb.find(isLikelyMale) ||
        gb[0] ||
        langList.find(isLikelyMale) ||
        langList[0];
      if (preferred) {
        const idx = langList.findIndex(v => v.name === preferred.name);
        if (idx > 0) setSettings(prev => ({ ...prev, voiceIndex: idx }));
      }
    };

    loadVoices();
    speechSynthesis.onvoiceschanged = loadVoices;

    // A viewer who installs a new language pack (Android/iOS settings) comes
    // back to the tab with new voices available. Re-read them on return so the
    // "no voice on this device" notice clears without a manual reload.
    const recheck = () => { try { loadVoices(); } catch {/* engine busy */} };
    const onVisible = () => { if (document.visibilityState === 'visible') recheck(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', recheck);

    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', recheck);
      speechSynthesis.cancel();
    };
  }, [isSupported]);


  // Get voices for current language
  const getVoicesForLanguage = useCallback((lang: string) => {
    return voicesForTag(voices, lang);
  }, [voices]);

  // Parse text into sentences.
  // Behaviour lives in one place now (src/lib/podcast/sentences.ts) so the
  // editor, the linker and the player can never disagree by one line.
  // The implementation there is a byte-identical move of what used to be here.
  const parseIntoSentences = useCallback((text: string): string[] => parseSentences(text), []);


  // Speak a single sentence
  const speakSentence = useCallback((index: number, sessionId: number) => {
    if (sessionRef.current !== sessionId) return;

    if (index < 0 || index >= sentencesRef.current.length) {
      clearWatchdog();
      stopKeepAlive();
      setIsSpeaking(false);
      setCurrentSentenceIndex(-1);
      onCompleteRef.current?.();
      return;
    }

    const sentence = sentencesRef.current[index];
    const utterance = new SpeechSynthesisUtterance(sentence);

    const recoverAfterCancel = (nextIndex: number) => {
      // Invalidate this utterance before cancel: Chrome dispatches its canceled
      // error asynchronously and must not be allowed to mark playback stopped.
      if (utteranceRef.current === utterance) utteranceRef.current = null;
      try { speechSynthesis.cancel(); } catch {}
      if (recoveryTimerRef.current) clearTimeout(recoveryTimerRef.current);
      recoveryTimerRef.current = setTimeout(() => {
        recoveryTimerRef.current = null;
        if (sessionRef.current === sessionId && !manualPauseRef.current) {
          speakSentence(nextIndex, sessionId);
        }
      }, 75);
    };
    
    // Apply the LATEST settings (read through a ref) so a voice/speed change
    // made mid-topic takes effect on the very next sentence instead of only
    // after the whole topic restarts.
    const live = settingsRef.current;
    utterance.rate = live.rate;
    utterance.pitch = live.pitch;
    utterance.volume = live.volume;

    // Set voice based on language
    const langVoices = voicesForTag(voicesRef.current, live.language);
    if (langVoices.length > 0) {
      const voiceIdx = Math.min(Math.max(0, live.voiceIndex), langVoices.length - 1);
      utterance.voice = langVoices[voiceIdx];
    }
    // Always tag the utterance with the language. Several Android engines do
    // not publish their installed voices through getVoices(), yet they speak
    // the right language when `lang` is set — without this they would read a
    // Russian script with an English voice.
    utterance.lang = utterance.voice?.lang || live.language;


    utterance.onstart = () => {
      if (sessionRef.current !== sessionId || utteranceRef.current !== utterance) return;
      setCurrentSentenceIndex(index);
      onSentenceChangeRef.current?.(index);
    };

    /**
     * Arm the stall watchdog for this sentence.
     *
     * Mobile engines often emit no boundary events, so "no progress event" is
     * NOT evidence of a stall there. Before recovering we ask the engine
     * whether it still considers itself speaking; if it does, we simply wait
     * again (bounded, so a truly wedged engine still recovers). Recovery on
     * mobile also never re-speaks the current sentence — repeating it is the
     * very symptom we are fixing — it continues from the next one.
     */
    const armWatchdog = (budget: number) => {
      clearWatchdog();
      watchdogRef.current = setTimeout(() => {
        if (sessionRef.current !== sessionId || manualPauseRef.current) return;
        let engineBusy = false;
        try { engineBusy = speechSynthesis.speaking && !speechSynthesis.paused; } catch { engineBusy = false; }
        if (engineBusy && graceRef.current > 0) {
          graceRef.current -= 1;
          armWatchdog(budget);
          return;
        }
        setRecovering(true);
        if (!mobileEngine && retriedRef.current !== index) {
          retriedRef.current = index;
          recoverAfterCancel(index);
        } else {
          recoverAfterCancel(index + 1);
        }
      }, budget);
    };

    // Boundary events prove the engine is still making audible progress.
    // Re-arm the watchdog so long sentences are not mistaken for a stall.
    utterance.onboundary = () => {
      if (sessionRef.current !== sessionId || utteranceRef.current !== utterance || manualPauseRef.current) return;
      armWatchdog(18000);
    };

    utterance.onend = () => {
      if (sessionRef.current !== sessionId || utteranceRef.current !== utterance) return;
      clearWatchdog();
      // Move to next sentence
      speakSentence(index + 1, sessionId);
    };

    utterance.onerror = (e) => {
      if (sessionRef.current !== sessionId || utteranceRef.current !== utterance) return;
      clearWatchdog();
      // 'interrupted' / 'canceled' are normal when switching sentences or stopping.
      const code = typeof e.error === 'string' ? e.error : '';
      if (code === 'interrupted' || code === 'canceled') {
        setIsSpeaking(false);
        return;
      }
      console.warn('TTS error:', code || e);
      if (code === 'synthesis-failed' || code === 'synthesis-unavailable' || code === 'audio-busy') {
        // Transient engine hiccup — skip this sentence and keep the narration going.
        recoveryTimerRef.current = setTimeout(() => speakSentence(index + 1, sessionId), 75);
        return;
      }
      setError(
        code === 'not-allowed'
          ? 'Narration blocked by the browser — tap play once to allow audio.'
          : 'Narration is unavailable on this device.',
      );
      setIsSpeaking(false);
    };

    utteranceRef.current = utterance;
    try {
      setError(null);
      setRecovering(false);
      speechSynthesis.speak(utterance);
      startKeepAlive();

      // Watchdog: generous upper bound on how long this sentence can take.
      const words = sentence.split(/\s+/).length;
      const budget = Math.min(30000, Math.max(18000, 6000 + (words / Math.max(0.5, live.rate)) * 900));
      // Mobile engines are slower and quieter about progress, so allow more
      // "still speaking" re-arms there before we intervene.
      graceRef.current = mobileEngine ? 6 : 2;
      armWatchdog(budget);
    } catch (err) {
      console.error('TTS speak() failed:', err);
      setError('Narration could not be started on this device.');
      setIsSpeaking(false);
    }
  }, [startKeepAlive, clearWatchdog, stopKeepAlive, mobileEngine]);


  /**
   * Start speaking from a specific sentence.
   *
   * `text` may be a ready-made sentence ARRAY. Prepared translations are stored
   * one line per English line, so passing the array keeps sentence indexes
   * identical to the English script and therefore keeps `sentence_media_links`
   * pointing at the right media. Never re-split a translated array here.
   */
  const speak = useCallback((
    text: string | string[],
    startIndex = 0,
    onSentenceChange?: (index: number) => void,
    onComplete?: () => void
  ) => {
    if (!isSupported) {
      setError('Text-to-speech is not supported in this browser/device.');
      setIsSpeaking(false);
      setIsPaused(false);
      setCurrentSentenceIndex(-1);
      return;
    }

    // New session for this speak request.
    sessionRef.current += 1;
    const sessionId = sessionRef.current;

    clearWatchdog();
    retriedRef.current = null;
    manualPauseRef.current = false;
    speechSynthesis.cancel();
    
    // A supplied array is used verbatim — no filtering, no re-splitting, so
    // index N here is always index N of the English script.
    const sentences = Array.isArray(text)
      ? text.map((s) => (s ?? '').toString())
      : parseIntoSentences(text);
    sentencesRef.current = sentences;
    onSentenceChangeRef.current = onSentenceChange || null;
    onCompleteRef.current = onComplete || null;
    
    if (sentences.length === 0) {
      stopKeepAlive();
      setIsSpeaking(false);
      setIsPaused(false);
      setCurrentSentenceIndex(-1);
      onCompleteRef.current?.();
      return;
    }
    
    setIsSpeaking(true);
    setIsPaused(false);
    // This call already uses the current voice settings — don't let the
    // "settings changed" watcher restart the same sentence a moment later.
    lastVoiceKeyRef.current = voiceKeyRef.current;
    speakSentence(startIndex, sessionId);
    // Android engines commonly publish their voice list only once synthesis
    // has actually started, so re-read it shortly after the first sentence.
    setTimeout(() => {
      try {
        const v = speechSynthesis.getVoices();
        if (v.length > 0) setVoices((prev) => (prev.length === v.length ? prev : v));
      } catch {/* engine busy */}
    }, 1200);
  }, [isSupported, parseIntoSentences, speakSentence, clearWatchdog, stopKeepAlive]);

  /**
   * Pause.
   *
   * MOBILE: `pause()` is unreliable (iOS may keep speaking, and `resume()`
   * restarts the sentence from the beginning), so we cancel outright and
   * remember the sentence. Resume then re-speaks that one sentence from its
   * start — which is what a mobile resume does anyway, only now predictably.
   */
  const pause = useCallback(() => {
    manualPauseRef.current = true;
    clearWatchdog();
    if (mobileEngine) {
      utteranceRef.current = null;
      try { speechSynthesis.cancel(); } catch {}
    } else {
      speechSynthesis.pause();
    }
    setIsPaused(true);
  }, [clearWatchdog, mobileEngine]);

  const resume = useCallback(() => {
    manualPauseRef.current = false;
    setIsPaused(false);

    if (mobileEngine) {
      const sessionId = ++sessionRef.current;
      retriedRef.current = null;
      setIsSpeaking(true);
      const idx = Math.max(0, currentSentenceIndex);
      setTimeout(() => {
        if (sessionRef.current !== sessionId || manualPauseRef.current) return;
        speakSentence(idx, sessionId);
      }, 50);
      return;
    }

    speechSynthesis.resume();
    const utterance = utteranceRef.current;
    const sessionId = sessionRef.current;
    if (utterance && currentSentenceIndex >= 0) {
      clearWatchdog();
      watchdogRef.current = setTimeout(() => {
        if (sessionRef.current !== sessionId || manualPauseRef.current) return;
        const current = utteranceRef.current;
        utteranceRef.current = null;
        try { speechSynthesis.cancel(); } catch {}
        recoveryTimerRef.current = setTimeout(() => {
          recoveryTimerRef.current = null;
          if (sessionRef.current === sessionId && !manualPauseRef.current && current) {
            speakSentence(currentSentenceIndex, sessionId);
          }
        }, 75);
      }, 18000);
    }
  }, [clearWatchdog, currentSentenceIndex, speakSentence, mobileEngine]);

  // Stop
  const stop = useCallback(() => {
    sessionRef.current += 1;
    manualPauseRef.current = false;
    clearWatchdog();
    stopKeepAlive();
    speechSynthesis.cancel();
    setIsSpeaking(false);
    setIsPaused(false);
    setRecovering(false);
    setCurrentSentenceIndex(-1);
  }, [clearWatchdog, stopKeepAlive]);

  // Jump to specific sentence
  const jumpToSentence = useCallback((index: number) => {
    // Cancel current speech and start fresh from the new sentence
    sessionRef.current += 1;
    const sessionId = sessionRef.current;
    clearWatchdog();
    retriedRef.current = null;
    manualPauseRef.current = false;
    utteranceRef.current = null;
    speechSynthesis.cancel();
    setCurrentSentenceIndex(index);
    onSentenceChangeRef.current?.(index);
    
    if (isSpeaking || isPaused) {
      // Start speaking from the new position with current session
      setIsPaused(false);
      setIsSpeaking(true);
      // Small delay to allow state updates before speaking
      setTimeout(() => {
        if (sessionRef.current !== sessionId) return;
        speakSentence(index, sessionId);
      }, 50);
    }
  }, [isSpeaking, isPaused, speakSentence, clearWatchdog]);

  // Navigate sentences
  const nextSentence = useCallback(() => {
    const next = currentSentenceIndex + 1;
    if (next < sentencesRef.current.length) {
      jumpToSentence(next);
    }
  }, [currentSentenceIndex, jumpToSentence]);

  const previousSentence = useCallback(() => {
    const prev = currentSentenceIndex - 1;
    if (prev >= 0) {
      jumpToSentence(prev);
    }
  }, [currentSentenceIndex, jumpToSentence]);

  // Update settings
  const updateSettings = useCallback((updates: Partial<TTSSettings>) => {
    setSettings(prev => ({ ...prev, ...updates }));
  }, []);

  /** Signals the UI that a voice change is being applied to live narration. */
  const [applyingVoice, setApplyingVoice] = useState(false);

  // Re-issue the current sentence whenever a voice-defining setting changes
  // during playback. Without this the engine keeps the old voice for the rest
  // of the topic and the viewer is left guessing why nothing changed.
  const voiceKey = `${settings.language}|${settings.voiceIndex}|${settings.rate}|${settings.pitch}`;
  const lastVoiceKeyRef = useRef(voiceKey);
  voiceKeyRef.current = voiceKey;
  useEffect(() => {
    if (lastVoiceKeyRef.current === voiceKey) return;
    lastVoiceKeyRef.current = voiceKey;
    if (!isSpeaking && !isPaused) return;
    const idx = Math.max(0, currentSentenceIndex);
    setApplyingVoice(true);
    const t = setTimeout(() => {
      const sessionId = ++sessionRef.current;
      clearWatchdog();
      retriedRef.current = null;
      manualPauseRef.current = false;
      utteranceRef.current = null;
      try { speechSynthesis.cancel(); } catch {}
      setIsPaused(false);
      setIsSpeaking(true);
      setTimeout(() => {
        if (sessionRef.current !== sessionId) return;
        speakSentence(idx, sessionId);
        setApplyingVoice(false);
      }, 60);
    }, 350); // debounce slider drags
    return () => clearTimeout(t);
  }, [voiceKey, isSpeaking, isPaused, currentSentenceIndex, speakSentence, clearWatchdog]);

  /**
   * Some engines (notably several Android ones) never publish their installed
   * voices through getVoices(). An empty list is therefore "unknown", NOT
   * "nothing installed" — claiming the latter produced the confusing case of a
   * phone happily speaking Russian while the dialog said it had no Russian.
   */
  const voicesDetected = voices.length > 0;

  /**
   * True when this device actually has a voice installed for the chosen
   * language. Selecting a language the device cannot speak silently falls back
   * to the default voice, so the player must be able to say so out loud.
   * When the device reports no voices at all we assume availability rather
   * than warn wrongly.
   */
  const hasVoiceForLanguage = useCallback(
    (code: string) => {
      if (voices.length === 0) return true;
      // Exact accent counts as available; a base-language voice does too, but
      // the player still says which one it fell back to.
      return voicesForTag(voices, code).length > 0;
    },
    [voices],
  );

  const voiceAvailable = hasVoiceForLanguage(settings.language);

  /** Single truthful label for the player's status line. */
  const status: TTSStatus = !isSupported
    ? 'unsupported'
    : error
      ? 'error'
      : applyingVoice
        ? 'switching'
        : recovering
          ? 'recovering'
          : isPaused
            ? 'paused'
            : isSpeaking
              ? (currentSentenceIndex < 0 ? 'starting' : 'playing')
              : 'idle';

  return {
    settings,
    updateSettings,
    isSpeaking,
    isPaused,
    currentSentenceIndex,
    voices,
    getVoicesForLanguage,
    hasVoiceForLanguage,
    voiceAvailable,
    voicesDetected,
    isSupported,
    applyingVoice,
    recovering,
    status,
    isMobileEngine: mobileEngine,


    error,
    speak,
    pause,
    resume,
    stop,
    jumpToSentence,
    nextSentence,
    previousSentence,
    parseIntoSentences,
    totalSentences: sentencesRef.current.length,
  };
}
