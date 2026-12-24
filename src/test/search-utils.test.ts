import { describe, expect, it } from 'vitest';
import { matchesSearch, type SearchMode } from '@/lib/searchUtils';

const match = (query: string, mode: SearchMode, ...fields: string[]) => matchesSearch(query, { mode, fields });

describe('shared search modes', () => {
  it('exact requires whole words, not letters inside another word', () => {
    expect(match('in', 'exact', 'clinical training')).toBe(false);
    expect(match('in', 'exact', 'in treatment')).toBe(true);
    expect(match('brace', 'exact', 'braces')).toBe(false);
  });
  it('exact phrases keep sequence and stay inside one field', () => {
    expect(match('upper arch', 'exact', 'Upper Arch.png')).toBe(true);
    expect(match('upper arch', 'exact', 'arch upper')).toBe(false);
    expect(match('upper arch', 'exact', 'upper', 'arch')).toBe(false);
  });
  it('partial requires every fragment, in any order across searchable fields', () => {
    expect(match('ortho lower', 'partial', 'Orthodontics', 'lower arch')).toBe(true);
    expect(match('ortho lower', 'partial', 'Orthodontics', 'upper arch')).toBe(false);
  });
  it('flexible tolerates a small word typo but rejects scattered letters', () => {
    expect(match('bracs', 'flexible', 'braces')).toBe(true);
    expect(match('orthodnotics', 'flexible', 'orthodontics')).toBe(true);
    expect(match('cat', 'flexible', 'clinical', 'arch', 'treatment')).toBe(false);
    expect(match('brace', 'flexible', 'bone', 'root', 'arch', 'clinical', 'enamel')).toBe(false);
  });
  it('flexible still requires every word and does not guess short typos', () => {
    expect(match('bracs upper', 'flexible', 'braces lower')).toBe(false);
    expect(match('ipr', 'flexible', 'ipx')).toBe(false);
  });
  it('no matches means no results in any mode', () => {
    for (const mode of ['exact', 'partial', 'flexible'] as const) {
      expect(match('zzzzzzzz', mode, 'clinical arch', 'treatment.png')).toBe(false);
      expect(match('   ', mode, 'clinical')).toBe(true);
    }
  });
  it('handles non-English whole words and literal punctuation', () => {
    expect(match('зуб', 'exact', 'зубы')).toBe(false);
    expect(match('зуб', 'exact', 'Зуб — схема')).toBe(true);
    expect(match('2x4 (arch)', 'exact', '2x4 (arch).png')).toBe(true);
    expect(match('2x4 (arch)', 'exact', '2x4 arch.png')).toBe(false);
  });
});