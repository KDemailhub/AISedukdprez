import { describe, it, expect } from 'vitest';
import { parseSentences, classifyDrift, normalizeForCompare } from '@/lib/podcast/sentences';

/**
 * The splitter is frozen: its output decides which stored sentence_index a
 * media cue fires on, so any behaviour change silently re-indexes live links.
 * These cases pin the exact behaviour proved against production data
 * (13 linked topics, 26 fields, 0 differences vs the old useTTS splitter).
 */
describe('parseSentences (frozen behaviour)', () => {
  it('strips tags, collapses whitespace and splits on . ! ?', () => {
    expect(parseSentences('<p>One. Two! Three?</p>')).toEqual(['One.', 'Two!', 'Three?']);
  });

  it('does NOT decode entities — &nbsp; keeps the sentence whole', () => {
    // Real stored row from the 2x4 course. Decoding the entity would split
    // this into two sentences and shift every later link by one.
    const s = parseSentences('tis is for understanding only.&nbsp; ignore contents on slide.');
    expect(s).toHaveLength(1);
  });

  it('drops empty fragments', () => {
    expect(parseSentences('<br>')).toEqual([]);
    expect(parseSentences('   ')).toEqual([]);
  });
});

describe('classifyDrift', () => {
  const link = (i: number, t: string) => ({ sentence_index: i, sentence_text: t });

  it('reports ok when the stored text still sits at its index', () => {
    const d = classifyDrift(['A one.', 'B two.'], [link(0, 'A one.')]);
    expect(d[0].state).toBe('ok');
  });

  it('ignores case and trailing punctuation when comparing', () => {
    expect(normalizeForCompare('Not later.')).toBe(normalizeForCompare('not later'));
  });

  it('detects a moved sentence and suggests the new index', () => {
    const d = classifyDrift(['X.', 'Third, the timing.'], [link(0, 'Third, the timing.')]);
    expect(d[0].state).toBe('moved');
    expect(d[0].suggestedIndex).toBe(1);
  });

  it('prefers the occurrence nearest the original index and flags ambiguity', () => {
    const sentences = ['Step one.', 'Filler.', 'Filler.', 'Step one.', 'Step one.'];
    const d = classifyDrift(sentences, [link(3, 'Step one.')]);
    // index 3 still matches, so this is ok — no silent movement
    expect(d[0].state).toBe('ok');

    const d2 = classifyDrift(sentences, [link(1, 'Step one.')]);
    expect(d2[0].state).toBe('moved');
    expect(d2[0].suggestedIndex).toBe(0); // nearest to 1
    expect(d2[0].ambiguous).toBe(true);
    expect(d2[0].candidateIndices.length).toBeGreaterThan(1);
  });

  it('reports changed when the sentence at that index was reworded', () => {
    const d = classifyDrift(['Second, the amount, zero point three millimetres.'], [link(0, 'Second, the amount.')]);
    expect(d[0].state).toBe('changed');
  });

  it('reports orphaned when the index is past the end of the script', () => {
    const d = classifyDrift(['Only one.'], [link(5, 'Gone forever.')]);
    expect(d[0].state).toBe('orphaned');
  });

  it('never mutates the input links', () => {
    const links = [link(0, 'A.')];
    const snapshot = JSON.stringify(links);
    classifyDrift(['B.'], links);
    expect(JSON.stringify(links)).toBe(snapshot);
  });
});
