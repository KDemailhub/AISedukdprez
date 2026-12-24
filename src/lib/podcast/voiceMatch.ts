/**
 * Choosing a narration voice for a language tag.
 *
 * Matching on the base language alone made "English (UK)" and "English (US)"
 * draw from exactly the same pool, so picking an accent changed the label and
 * nothing that could be heard. An exact regional match always wins; the base
 * language is used only when the device has no regional voice at all.
 */
export interface VoiceLike { lang: string; name?: string }

export const voicesForTag = <T extends VoiceLike>(all: T[], lang: string): T[] => {
  const tag = (lang || '').toLowerCase().replace('_', '-');
  const base = tag.split('-')[0];
  if (!base) return [];
  const norm = (v: T) => v.lang.toLowerCase().replace('_', '-');
  const exact = all.filter((v) => norm(v) === tag);
  if (exact.length > 0) return exact;
  return all.filter((v) => norm(v).split('-')[0] === base);
};

/**
 * Best-effort voice-style classification.
 *
 * Device audio is named wildly inconsistently across Windows / macOS /
 * Android / iOS, so anything we cannot recognise is reported as 'default'
 * rather than guessed — the listener then simply keeps the system choice.
 */
export type VoiceStyle = 'default' | 'male' | 'female';

const MALE_HINTS = ['male', 'daniel', 'arthur', 'oliver', 'george', 'james', 'brian', 'ryan', 'thomas', 'guy', 'alex', 'fred', 'dmitri', 'yuri', 'pavel'];
const FEMALE_HINTS = ['female', 'serena', 'kate', 'martha', 'sonia', 'libby', 'hazel', 'fiona', 'karen', 'moira', 'samantha', 'stephanie', 'victoria', 'zira', 'milena', 'svetlana', 'irina', 'tatyana'];

export const classifyVoiceStyle = (v: VoiceLike): VoiceStyle => {
  const n = (v.name || '').toLowerCase();
  if (!n) return 'default';
  // "female" contains "male", so the female check must run first.
  if (FEMALE_HINTS.some((h) => n.includes(h))) return 'female';
  if (MALE_HINTS.some((h) => n.includes(h))) return 'male';
  return 'default';
};

/** Distinct regional tags present in a voice list, e.g. ['en-GB','en-US']. */
export const accentsOf = (voices: VoiceLike[]): string[] =>
  Array.from(new Set(voices.map((v) => (v.lang || '').replace('_', '-')).filter(Boolean)));

/**
 * Resolves the listener's "audio options" choice back to an index into the
 * language-filtered voice list — the single value playback actually uses.
 * Returns 0 (system default) when nothing matches, so a choice can never
 * leave the player without audio.
 */
export const indexForChoice = (
  voices: VoiceLike[],
  style: VoiceStyle,
  accent: string | 'default',
): number => {
  const idx = voices.findIndex((v) => {
    const styleOk = style === 'default' || classifyVoiceStyle(v) === style;
    const accentOk = accent === 'default' || (v.lang || '').replace('_', '-') === accent;
    return styleOk && accentOk;
  });
  return idx >= 0 ? idx : 0;
};
