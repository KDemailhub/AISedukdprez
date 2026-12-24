import { describe, it, expect } from 'vitest';
import { parseSentences } from '@/lib/podcast/sentences';
import {
  NARRATION_LANGUAGES,
  TARGET_LANGUAGES,
  TopicTranslation,
  fingerprintSentences,
  isHumanReviewed,
  isPlayable,
  isSourceLanguage,
  languageBase,
  languageLabel,
  realign,
  translationState,
} from '@/lib/podcast/translation';

const row = (over: Partial<TopicTranslation> = {}): TopicTranslation => ({
  topic_id: 't1',
  language: 'ru-RU',
  sentences: ['A.', 'B.'],
  human_edited: [false, false],
  source_fingerprint: fingerprintSentences(['One.', 'Two.']),
  source_sentence_count: 2,
  status: 'ready',
  provider: 'browser',
  ...over,
});

describe('language set', () => {
  it('offers exactly French, Russian and Hindi as translation targets', () => {
    expect(TARGET_LANGUAGES.map((l) => l.base).sort()).toEqual(['fr', 'hi', 'ru']);
  });

  it('treats every English variant as the authored source', () => {
    expect(NARRATION_LANGUAGES.filter((l) => isSourceLanguage(l.code)).every((l) => l.base === 'en')).toBe(true);
    expect(isSourceLanguage('fr-FR')).toBe(false);
    expect(languageBase('hi-IN')).toBe('hi');
    expect(languageLabel('ru-RU')).toBe('Russian');
  });
});

describe('one splitter, parameterised', () => {
  it('English output is unchanged by the locale parameter existing', () => {
    const english = '<p>The plan arrives. It says 0.3 mm! Does it? Yes.</p>';
    expect(parseSentences(english)).toEqual(['The plan arrives.', 'It says 0.3 mm!', 'Does it?', 'Yes.']);
    // Passing the Hindi locale must not change ENGLISH behaviour either.
    expect(parseSentences(english, 'hi')).toEqual(parseSentences(english));
  });

  it('splits Hindi on the danda only in the Hindi locale', () => {
    const hindi = 'यह पहला वाक्य है। यह दूसरा वाक्य है।';
    expect(parseSentences(hindi, 'hi')).toHaveLength(2);
    // Default (English) rule leaves it whole — proof the default is untouched.
    expect(parseSentences(hindi)).toHaveLength(1);
  });

  it('keeps a Russian paragraph aligned with its own full stops', () => {
    const ru = 'Из лаборатории поступает план лечения. В нём — одна короткая строка. Эмаль не восстанавливается.';
    expect(parseSentences(ru)).toHaveLength(3);
  });
});

describe('translation state', () => {
  const fp = fingerprintSentences(['One.', 'Two.']);

  it('is ready only when complete and matching the current script', () => {
    expect(translationState(row(), fp, 2)).toBe('ready');
    expect(isPlayable(row(), fp, 2)).toBe(true);
  });

  it('goes stale when the script changes', () => {
    expect(translationState(row(), fingerprintSentences(['One.', 'Two!', 'Three.']), 3)).toBe('stale');
    expect(isPlayable(row(), fingerprintSentences(['Changed.']), 1)).toBe(false);
  });

  it('reports a failed attempt as failed, not as an empty draft', () => {
    expect(translationState(row({ status: 'failed' }), fp, 2)).toBe('failed');
    expect(translationState(row({ status: 'failed', source_fingerprint: 'old' }), fp, 2)).toBe('failed');
  });

  it('treats a blank line as an incomplete draft', () => {
    expect(translationState(row({ sentences: ['A.', ''] }), fp, 2)).toBe('draft');
  });

  it('is none when nothing has been prepared', () => {
    expect(translationState(undefined, fp, 2)).toBe('none');
  });
});

describe('human review labelling', () => {
  it('stays a machine translation when only one line was edited', () => {
    expect(isHumanReviewed(row({ human_edited: [true, false] }))).toBe(false);
  });

  it('is human-reviewed only when every line is', () => {
    expect(isHumanReviewed(row({ human_edited: [true, true] }))).toBe(true);
    expect(isHumanReviewed(undefined)).toBe(false);
  });
});

describe('realign', () => {
  it('always returns exactly the source length, keeping same-position work', () => {
    const r = realign(row({ sentences: ['A.', 'B.', 'C.'], human_edited: [true, false, true] }), 2);
    expect(r.sentences).toEqual(['A.', 'B.']);
    expect(r.human_edited).toEqual([true, false]);

    const grown = realign(row(), 4);
    expect(grown.sentences).toHaveLength(4);
    expect(grown.sentences[3]).toBe('');
  });
});

describe('fingerprint', () => {
  it('is stable and changes with any edit', () => {
    expect(fingerprintSentences(['a', 'b'])).toBe(fingerprintSentences(['a', 'b']));
    expect(fingerprintSentences(['a', 'b'])).not.toBe(fingerprintSentences(['a', 'b.']));
    expect(fingerprintSentences(['a', 'b'])).not.toBe(fingerprintSentences(['a', 'b', 'c']));
  });
});
