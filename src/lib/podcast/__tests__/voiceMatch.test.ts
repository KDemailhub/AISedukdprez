import { describe, it, expect } from 'vitest';
import { voicesForTag, classifyVoiceStyle, accentsOf, indexForChoice } from '../voiceMatch';

const voices = [
  { lang: 'en-US', name: 'Samantha' },
  { lang: 'en-GB', name: 'Daniel' },
  { lang: 'en_AU', name: 'Karen' },
  { lang: 'ru-RU', name: 'Milena' },
];

describe('voicesForTag', () => {
  it('picks the exact accent, not just the language', () => {
    expect(voicesForTag(voices, 'en-GB').map((v) => v.name)).toEqual(['Daniel']);
    expect(voicesForTag(voices, 'en-US').map((v) => v.name)).toEqual(['Samantha']);
  });

  it('treats underscore tags from some devices as the same accent', () => {
    expect(voicesForTag(voices, 'en-AU').map((v) => v.name)).toEqual(['Karen']);
  });

  it('is case-insensitive', () => {
    expect(voicesForTag(voices, 'EN-gb').map((v) => v.name)).toEqual(['Daniel']);
  });

  it('falls back to the base language when the accent is not installed', () => {
    expect(voicesForTag(voices, 'en-IN').map((v) => v.name)).toEqual(['Samantha', 'Daniel', 'Karen']);
  });

  it('returns nothing when the language is absent or empty', () => {
    expect(voicesForTag(voices, 'ja-JP')).toEqual([]);
    expect(voicesForTag(voices, '')).toEqual([]);
  });

  it('accepts a bare language tag', () => {
    expect(voicesForTag(voices, 'ru').map((v) => v.name)).toEqual(['Milena']);
  });
});

describe('audio options', () => {
  const voices = [
    { lang: 'en-GB', name: 'Daniel' },
    { lang: 'en-GB', name: 'Serena' },
    { lang: 'en-US', name: 'Microsoft Zira' },
  ];
  it('classifies male and female without mistaking "female" for "male"', () => {
    expect(classifyVoiceStyle({ lang: 'en-GB', name: 'Female voice' })).toBe('female');
    expect(classifyVoiceStyle({ lang: 'en-GB', name: 'Daniel' })).toBe('male');
    expect(classifyVoiceStyle({ lang: 'ru-RU', name: 'ru-ru-x-abc' })).toBe('default');
  });
  it('lists distinct accents', () => {
    expect(accentsOf(voices)).toEqual(['en-GB', 'en-US']);
  });
  it('resolves a choice to an index and falls back to the default', () => {
    expect(indexForChoice(voices, 'female', 'en-GB')).toBe(1);
    expect(indexForChoice(voices, 'male', 'en-US')).toBe(0);
    expect(indexForChoice(voices, 'default', 'default')).toBe(0);
  });
});
