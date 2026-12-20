/**
 * Speech setting: the instrument must "say" the message faithfully and musically.
 */
import { describe, expect, it } from 'vitest';
import { compose, MOOD_LIST, MOODS, type Composition } from '../src/music';
import { analyzeProsody, splitSpelling } from '../src/music/speech/prosody';
import { parseRoman } from '../src/music/chords';
import { pc } from '../src/music/scales';

const MESSAGES = [
  'Hey, I miss you. I wish I was there with you.',
  'Happy Birthday, Maya! I hope this year brings you beautiful memories.',
  'Where are you? Are you coming home tonight?',
  'Thank you for everything, Grandma.',
  'Remember those summer evenings back home? We were so young.',
  'I love you more every day, Anna.',
  'Good luck on your new journey, Arjun!',
  'Devadarsan',
  'I am so proud of you',
];

const MATRIX: Composition[] = MOOD_LIST.flatMap((mood) => MESSAGES.map((text) => compose({ text, mood })));
const melodyOf = (c: Composition) => c.notes.filter((n) => n.part === 'melody').sort((a, b) => a.start - b.start);
const chordAt = (c: Composition, beat: number) =>
  parseRoman(([...c.chords].reverse().find((ch) => beat >= ch.start - 1e-6) ?? c.chords[0]).roman, c.key);
const words = (text: string) => text.match(/[A-Za-z0-9]+(?:'[A-Za-z]+)?/g) ?? [];

describe('prosody', () => {
  it('finds sentence stress like a speaker would', () => {
    const [hey, miss, wish] = analyzeProsody('Hey, I miss you. I wish I was there with you.');
    expect(hey.kind).toBe('continuation');
    expect(miss.syllables.map((s) => s.stress)).toEqual([0, 1, 0]); // I MISS you
    expect(miss.syllables.find((s) => s.nuclear)?.word).toBe('miss');
    expect(wish.syllables.filter((s) => s.stress === 1).map((s) => s.word)).toEqual(['wish', 'there']);
  });

  it('classifies phrase types from punctuation and question words', () => {
    const kinds = analyzeProsody('Where are you? Are you coming home tonight? Happy birthday! I miss you.').map((p) => p.kind);
    expect(kinds).toEqual(['wh-question', 'question', 'exclamation', 'statement']);
  });

  it('uses dictionary syllables and stress, with a fallback for names', () => {
    const [p] = analyzeProsody('beautiful Devadarsan');
    expect(p.syllables.filter((s) => s.word === 'beautiful').map((s) => s.stress)).toEqual([1, 0, 0]);
    expect(p.syllables.filter((s) => s.word === 'Devadarsan')).toHaveLength(4);
  });

  it('splits spelling into readable syllables', () => {
    expect(splitSpelling('birthday', 2)).toEqual(['birth', 'day']);
    expect(splitSpelling('missing', 2)).toEqual(['mis', 'sing']);
    expect(splitSpelling('together', 3)).toEqual(['to', 'ge', 'ther']);
  });
});

describe('the melody speaks the exact words', () => {
  it('plays one note per syllable, in order, nothing added or repeated', () => {
    for (const c of MATRIX) {
      const m = melodyOf(c);
      const spoken = analyzeProsody(c.interpretation.text).flatMap((p) => p.syllables);
      expect(m.length).toBe(spoken.length);
      expect(m.map((n) => n.lyric)).toEqual(spoken.map((s) => s.text));
      // Words come out exactly once each, in the order written.
      const sung = m.filter((n, i) => i === 0 || m[i - 1].word !== n.word || n.lyric === spoken[i].text && spoken[i].indexInWord === 0);
      expect(sung.map((n) => n.word)).toEqual(words(c.interpretation.text));
    }
  });

  it('puts every phrase’s main accent on a strong beat', () => {
    for (const c of MATRIX) {
      const bpb = c.timeSignature[0];
      const m = melodyOf(c);
      const spoken = analyzeProsody(c.interpretation.text);
      const flat = spoken.flatMap((x) => x.syllables);
      for (const p of spoken) {
        const idx = flat.indexOf(p.syllables.find((s) => s.nuclear)!);
        const pos = m[idx].start % bpb;
        expect(pos === 0 || (bpb === 4 && pos === 2), `${c.mood} “${p.text}” accent at ${pos}`).toBe(true);
      }
    }
  });

  it('plays stressed syllables louder than unstressed ones', () => {
    for (const c of MATRIX) {
      const m = melodyOf(c);
      const spoken = analyzeProsody(c.interpretation.text).flatMap((p) => p.syllables);
      const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
      const stressed = m.filter((_, i) => spoken[i].stress === 1).map((n) => n.velocity);
      const weak = m.filter((_, i) => spoken[i].stress === 0).map((n) => n.velocity);
      if (weak.length) expect(avg(stressed)).toBeGreaterThan(avg(weak));
    }
  });

  it('never overlaps melody notes and keeps them in the mood register', () => {
    for (const c of MATRIX) {
      const m = melodyOf(c);
      const [lo, hi] = MOODS[c.mood].melody.range;
      m.forEach((n, i) => {
        expect(n.pitch).toBeGreaterThanOrEqual(lo);
        expect(n.pitch).toBeLessThanOrEqual(hi);
        if (i) expect(n.start).toBeGreaterThanOrEqual(m[i - 1].start + m[i - 1].duration - 1e-6);
      });
    }
  });
});

describe('the melody is musical', () => {
  it('ends a final statement on the tonic over I, and always closes on the tonic chord', () => {
    for (const c of MATRIX) {
      const m = melodyOf(c);
      const last = m[m.length - 1];
      const phrases = analyzeProsody(c.interpretation.text);
      const finalKind = phrases[phrases.length - 1].kind;
      const closing = chordAt(c, c.lengthBeats - 0.01);
      expect(closing.rootDegree).toBe(0);
      if (finalKind === 'statement' || finalKind === 'exclamation') {
        expect(pc(last.pitch), `${c.mood} “${c.interpretation.text}”`).toBe(c.key.tonic);
        expect(chordAt(c, last.start).rootDegree).toBe(0);
      } else {
        // A closing question stays open: its note is held into the final tonic chord.
        expect(closing.pcs).toContain(pc(last.pitch));
      }
    }
  });

  it('leaves questions open on the dominant', () => {
    for (const c of MATRIX) {
      const m = melodyOf(c);
      let i = 0;
      for (const p of analyzeProsody(c.interpretation.text)) {
        i += p.syllables.length;
        if (p.kind === 'question' || p.kind === 'wh-question') {
          expect(chordAt(c, m[i - 1].start).rootDegree, `${c.mood} “${p.text}”`).toBe(4);
        }
      }
    }
  });

  it('avoids awkward leaps inside a phrase and keeps stressed syllables on chord tones', () => {
    for (const c of MATRIX) {
      const m = melodyOf(c);
      const spoken = analyzeProsody(c.interpretation.text);
      const firstOfPhrase = new Set<number>();
      let i = 0;
      for (const p of spoken) {
        firstOfPhrase.add(i);
        i += p.syllables.length;
      }
      const flat = spoken.flatMap((p) => p.syllables);
      m.forEach((n, k) => {
        if (k && !firstOfPhrase.has(k)) {
          const leap = Math.abs(n.pitch - m[k - 1].pitch);
          expect([6, 10, 11], `${c.mood} “${c.interpretation.text}” at ${n.lyric}`).not.toContain(leap);
          expect(leap).toBeLessThanOrEqual(12);
        }
        if (flat[k].stress === 1) expect(chordAt(c, n.start).pcs, `${c.mood} ${n.lyric}`).toContain(pc(n.pitch));
      });
    }
  });

  it('is deterministic', () => {
    const a = compose({ text: 'Hey, I miss you.', mood: 'sad' });
    expect(compose({ text: 'Hey, I miss you.', mood: 'sad' })).toEqual(a);
    expect(a.setting).toBe('speech');
  });
});
