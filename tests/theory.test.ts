import { describe, expect, it } from 'vitest';
import { parseRoman } from '../src/music/chords';
import { keyName, scalePitchClasses, spellDegree } from '../src/music/scales';
import { countSyllables, interpretText, suggestMood } from '../src/music/interpret';
import { createRng, hashString } from '../src/music/random';
import type { Key } from '../src/music/types';

const C_MAJOR: Key = { tonic: 0, mode: 'major' };
const A_MINOR: Key = { tonic: 9, mode: 'minor' };
const names = (pcs: number[]) => pcs.map((p) => ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'][p]);

describe('scales', () => {
  it('builds major and natural minor scales', () => {
    expect(names(scalePitchClasses(C_MAJOR))).toEqual(['C', 'D', 'E', 'F', 'G', 'A', 'B']);
    expect(names(scalePitchClasses(A_MINOR))).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G']);
  });

  it('names keys with conventional accidentals', () => {
    expect(keyName({ tonic: 10, mode: 'major' })).toBe('Bb major');
    expect(keyName({ tonic: 1, mode: 'minor' })).toBe('C# minor');
  });

  it('spells notes from their scale degree', () => {
    const D_MAJOR: Key = { tonic: 2, mode: 'major' };
    expect(spellDegree(70, 5, D_MAJOR)).toBe('Bb4'); // borrowed b6 in D major
    expect(spellDegree(73, 6, { tonic: 2, mode: 'minor' })).toBe('C#5'); // leading tone in D minor
  });
});

describe('roman numeral chords', () => {
  it('parses diatonic triads and sevenths', () => {
    expect(names(parseRoman('I', C_MAJOR).pcs)).toEqual(['C', 'E', 'G']);
    expect(names(parseRoman('ii7', C_MAJOR).pcs)).toEqual(['D', 'F', 'A', 'C']);
    expect(names(parseRoman('Imaj7', C_MAJOR).pcs)).toEqual(['C', 'E', 'G', 'B']);
    expect(parseRoman('ii7', C_MAJOR).name).toBe('Dm7');
  });

  it('gives the minor-key dominant its raised leading tone', () => {
    const v7 = parseRoman('V7', A_MINOR);
    expect(names(v7.pcs)).toEqual(['E', 'Ab', 'B', 'D']); // Ab here = G#
    expect(v7.name).toBe('E7');
    expect(v7.dominant).toBe(true);
  });

  it('handles borrowed and secondary chords', () => {
    expect(names(parseRoman('iv', C_MAJOR).pcs)).toEqual(['F', 'Ab', 'C']);
    expect(names(parseRoman('bVI', C_MAJOR).pcs)).toEqual(['Ab', 'C', 'Eb']);
    expect(parseRoman('bVI', C_MAJOR).name).toBe('Ab');
    expect(names(parseRoman('III7', C_MAJOR).pcs)).toEqual(['E', 'Ab', 'B', 'D']); // V7/vi
    expect(names(parseRoman('II', C_MAJOR).pcs)).toEqual(['D', 'F#', 'A']); // Lydian colour
  });

  it('tracks which scale degree each chord tone spells', () => {
    const v = parseRoman('V', A_MINOR);
    expect(v.tones.map((t) => t.degree)).toEqual([4, 6, 1]);
  });

  it('rejects unknown symbols', () => {
    expect(() => parseRoman('Xmaj9', C_MAJOR)).toThrow();
  });
});

describe('seeded randomness', () => {
  it('is deterministic per seed and differs across seeds', () => {
    const a = createRng(42);
    const b = createRng(42);
    const c = createRng(43);
    const seqA = Array.from({ length: 5 }, () => a.next());
    expect(Array.from({ length: 5 }, () => b.next())).toEqual(seqA);
    expect(Array.from({ length: 5 }, () => c.next())).not.toEqual(seqA);
    expect(hashString('Maya')).toBe(hashString('Maya'));
  });
});

describe('text interpretation', () => {
  it('suggests a mood from the words', () => {
    expect(suggestMood('Happy birthday!! Have a wonderful party')).toBe('happy');
    expect(suggestMood('I miss you so much, it hurts')).toBe('sad');
    expect(suggestMood('I love you, my darling, forever')).toBe('romantic');
    expect(suggestMood('Remember those summer days back home')).toBe('nostalgic');
    expect(suggestMood('Dreaming under the stars and the moon')).toBe('dreamy');
    expect(suggestMood('Good luck on your new journey')).toBe('hopeful');
  });

  it('finds a name as the focus word', () => {
    const i = interpretText('Happy Birthday, Maya. I hope this year brings you beautiful memories.');
    expect(i.focusWord).toBe('Maya');
    expect(i.focusIsName).toBe(true);
    expect(i.occasion).toBe('birthday');
  });

  it('falls back to a meaningful word when there is no name', () => {
    const i = interpretText('under the stars we drift away');
    expect(i.focusIsName).toBe(false);
    expect(['stars', 'drift']).toContain(i.focusWord);
  });

  it('counts syllables reasonably', () => {
    expect(countSyllables('Maya')).toBe(2);
    expect(countSyllables('Devadarsan')).toBe(4);
    expect(countSyllables('love')).toBe(1);
    expect(countSyllables('beautiful')).toBe(3);
  });
});
