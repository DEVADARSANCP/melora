/**
 * Musical-property tests for the composition engine.
 *
 * Every test runs over a matrix of moods × lengths × texts, so the rules are
 * checked on hundreds of generated pieces, not on one hand-picked example.
 */
import { describe, expect, it } from 'vitest';
import { compose, MOOD_LIST, MOODS, type Composition, type CompositionLength, type NoteEvent } from '../src/music';
import { parseRoman, type Chord } from '../src/music/chords';
import { pc } from '../src/music/scales';

const TEXTS = [
  'Happy Birthday, Maya. I hope this year brings you beautiful memories.',
  'I miss you every day',
  'Good luck on your new journey, Arjun!',
  'Under the stars we drift away',
  'Thank you for everything, Grandma',
  'Remember those summer evenings back home?',
  'Devadarsan',
  'Love',
];
const LENGTHS: CompositionLength[] = ['short', 'medium', 'long'];

const MATRIX: Composition[] = [];
for (const mood of MOOD_LIST) {
  for (const length of LENGTHS) {
    for (const text of TEXTS) MATRIX.push(compose({ text, mood, length, setting: 'theme' }));
  }
}

const melodyOf = (c: Composition) => c.notes.filter((n) => n.part === 'melody').sort((a, b) => a.start - b.start);
const accompOf = (c: Composition) => c.notes.filter((n) => n.part === 'accompaniment');
const beatsPerBar = (c: Composition) => c.timeSignature[0];

function chordAt(c: Composition, beat: number): Chord {
  const ev = [...c.chords].reverse().find((ch) => beat >= ch.start - 1e-6) ?? c.chords[0];
  return parseRoman(ev.roman, c.key);
}

/** Bars where a phrase starts: crossing into them is a phrase boundary, not a melodic leap. */
function phraseStartBeats(c: Composition): Set<number> {
  return new Set(c.sections.filter((s) => s.role !== 'intro').map((s) => s.startBar * beatsPerBar(c)));
}

/** Cadence bar downbeats (bar 4 of every phrase). */
function cadenceBeats(c: Composition): Set<number> {
  return new Set(c.sections.filter((s) => s.role !== 'intro').map((s) => (s.startBar + s.bars - 1) * beatsPerBar(c)));
}

describe('determinism', () => {
  it('produces identical output for identical input', () => {
    const a = compose({ text: 'Happy Birthday, Maya', mood: 'happy', setting: 'theme' });
    const b = compose({ text: 'Happy Birthday, Maya', mood: 'happy', setting: 'theme' });
    expect(b).toEqual(a);
  });

  it('produces a different piece for a different variation or text', () => {
    const base = compose({ text: 'Happy Birthday, Maya', mood: 'happy', setting: 'theme' });
    const variation = compose({ text: 'Happy Birthday, Maya', mood: 'happy', variation: 1, setting: 'theme' });
    const other = compose({ text: 'Happy Birthday, Leo', mood: 'happy', setting: 'theme' });
    expect(variation.notes).not.toEqual(base.notes);
    expect(other.notes).not.toEqual(base.notes);
  });

  it('works with empty text and without an explicit mood', () => {
    const c = compose({ text: '' });
    expect(c.notes.length).toBeGreaterThan(0);
    expect(c.title).toBe('Untitled Melody');
  });
});

describe('structure', () => {
  it('fills the declared length exactly and keeps events inside it', () => {
    for (const c of MATRIX) {
      expect(c.lengthBeats).toBe(c.bars * beatsPerBar(c));
      const chordTotal = c.chords.reduce((sum, ch) => sum + ch.duration, 0);
      expect(chordTotal).toBeCloseTo(c.lengthBeats);
      for (const n of c.notes) {
        expect(n.start).toBeGreaterThanOrEqual(0);
        expect(n.start + n.duration).toBeLessThanOrEqual(c.lengthBeats + 1e-6);
        expect(n.duration).toBeGreaterThan(0);
        expect(n.velocity).toBeGreaterThanOrEqual(1);
        expect(n.velocity).toBeLessThanOrEqual(127);
      }
    }
  });

  it('uses the expected bar counts per length', () => {
    const bars = { short: 8, medium: 17, long: 25 };
    for (const c of MATRIX) {
      const length = c.bars === 8 ? 'short' : c.bars === 17 ? 'medium' : 'long';
      expect(c.bars).toBe(bars[length]);
    }
  });

  it('keeps tempo inside the mood range and slows down at the end', () => {
    for (const c of MATRIX) {
      const [lo, hi] = MOODS[c.mood].tempo;
      expect(c.tempo).toBeGreaterThanOrEqual(lo);
      expect(c.tempo).toBeLessThanOrEqual(hi);
      const last = c.tempoMap[c.tempoMap.length - 1];
      expect(last.bpm).toBeLessThan(c.tempo);
    }
  });
});

describe('harmony and cadences', () => {
  it('ends every half-cadence phrase on the dominant', () => {
    for (const c of MATRIX) {
      for (const s of c.sections.filter((x) => x.cadence === 'half')) {
        const cadenceBar = (s.startBar + s.bars - 1) * beatsPerBar(c);
        const roman = c.chords.filter((ch) => ch.start >= cadenceBar && ch.start < cadenceBar + beatsPerBar(c));
        expect(roman.some((ch) => /^V/.test(ch.roman))).toBe(true);
      }
    }
  });

  it('approaches every authentic cadence from a dominant chord', () => {
    for (const c of MATRIX) {
      for (const s of c.sections.filter((x) => x.cadence === 'authentic')) {
        const cadenceBar = (s.startBar + s.bars - 1) * beatsPerBar(c);
        expect(chordAt(c, cadenceBar - 0.01).rootDegree).toBe(4);
        expect(chordAt(c, cadenceBar).rootDegree).toBe(0);
      }
    }
  });

  it('ends the piece on the tonic in melody, harmony and bass', () => {
    for (const c of MATRIX) {
      const melody = melodyOf(c);
      expect(pc(melody[melody.length - 1].pitch)).toBe(c.key.tonic);
      expect(chordAt(c, c.lengthBeats - 0.01).rootDegree).toBe(0);
      const lastBarStart = (c.bars - 1) * beatsPerBar(c);
      const finalBass = Math.min(...accompOf(c).filter((n) => n.start >= lastBarStart).map((n) => n.pitch));
      expect(pc(finalBass)).toBe(c.key.tonic);
    }
  });

  it('lands half cadences on a tone of the dominant chord', () => {
    for (const c of MATRIX) {
      const melody = melodyOf(c);
      for (const s of c.sections.filter((x) => x.cadence === 'half')) {
        const beat = (s.startBar + s.bars - 1) * beatsPerBar(c);
        const note = melody.find((n) => Math.abs(n.start - beat) < 1e-6)!;
        expect(chordAt(c, beat).pcs).toContain(pc(note.pitch));
      }
    }
  });
});

describe('melody', () => {
  it('is a single line: no overlapping notes', () => {
    for (const c of MATRIX) {
      const m = melodyOf(c);
      for (let i = 1; i < m.length; i++) expect(m[i].start).toBeGreaterThanOrEqual(m[i - 1].start + m[i - 1].duration - 1e-6);
    }
  });

  it('stays inside the mood register', () => {
    for (const c of MATRIX) {
      const [lo, hi] = MOODS[c.mood].melody.range;
      for (const n of melodyOf(c)) {
        expect(n.pitch).toBeGreaterThanOrEqual(lo);
        expect(n.pitch).toBeLessThanOrEqual(hi);
      }
    }
  });

  it('uses only notes of the key or of the sounding chord', () => {
    for (const c of MATRIX) {
      for (const n of melodyOf(c)) {
        const ok = c.scale.includes(pc(n.pitch)) || chordAt(c, n.start).pcs.includes(pc(n.pitch));
        expect(ok, `${c.title} ${c.mood}: pitch ${n.pitch} at beat ${n.start}`).toBe(true);
      }
    }
  });

  it('puts chord tones on strong beats (except the cadence approach note)', () => {
    let checked = 0;
    for (const c of MATRIX) {
      const m = melodyOf(c);
      const cadences = cadenceBeats(c);
      const bpb = beatsPerBar(c);
      m.forEach((n, i) => {
        const pos = n.start % bpb;
        const strong = pos === 0 || (bpb === 4 && pos === 2);
        const isApproach = i < m.length - 1 && cadences.has(m[i + 1].start);
        if (!strong || isApproach) return;
        checked++;
        expect(chordAt(c, n.start).pcs, `${c.title} ${c.mood} beat ${n.start}`).toContain(pc(n.pitch));
      });
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('never leaps by a tritone, a 7th or more than an octave within a phrase', () => {
    for (const c of MATRIX) {
      const m = melodyOf(c);
      const starts = phraseStartBeats(c);
      const cadences = cadenceBeats(c);
      for (let i = 1; i < m.length; i++) {
        if (starts.has(m[i].start) || cadences.has(m[i].start)) continue;
        const leap = Math.abs(m[i].pitch - m[i - 1].pitch);
        expect([6, 10, 11], `${c.title} ${c.mood} beat ${m[i].start}`).not.toContain(leap);
        expect(leap).toBeLessThanOrEqual(12);
      }
    }
  });

  it('approaches every cadence note by step (or a 3rd at most)', () => {
    for (const c of MATRIX) {
      const m = melodyOf(c);
      for (const beat of cadenceBeats(c)) {
        const i = m.findIndex((n) => Math.abs(n.start - beat) < 1e-6);
        const leap = Math.abs(m[i].pitch - m[i - 1].pitch);
        expect(leap, `${c.title} ${c.mood} cadence at ${beat}`).toBeLessThanOrEqual(4);
      }
    }
  });

  it('mostly moves by step: a singable line', () => {
    let steps = 0;
    let moves = 0;
    for (const c of MATRIX) {
      const m = melodyOf(c);
      for (let i = 1; i < m.length; i++) {
        const leap = Math.abs(m[i].pitch - m[i - 1].pitch);
        moves++;
        if (leap <= 4) steps++;
      }
    }
    expect(steps / moves).toBeGreaterThan(0.75);
  });

  it('restates the opening bar in the consequent (parallel period)', () => {
    for (const c of MATRIX) {
      const bpb = beatsPerBar(c);
      const ant = c.sections.find((s) => s.role === 'antecedent')!;
      const cons = c.sections.find((s) => s.role === 'consequent')!;
      const bar = (startBar: number) =>
        melodyOf(c)
          .filter((n) => n.start >= startBar * bpb && n.start < (startBar + 1) * bpb)
          .map((n) => [n.pitch, n.start - startBar * bpb]);
      expect(bar(cons.startBar), `${c.title} ${c.mood}`).toEqual(bar(ant.startBar));
    }
  });
});

describe('accompaniment', () => {
  it('stays below the melody', () => {
    let below = 0;
    let total = 0;
    for (const c of MATRIX) {
      const m = melodyOf(c);
      for (const a of accompOf(c)) {
        const sounding = m.find((n) => n.start <= a.start && n.start + n.duration > a.start);
        if (!sounding) continue;
        total++;
        if (a.pitch < sounding.pitch) below++;
      }
    }
    expect(below / total).toBeGreaterThan(0.99);
  });

  it('plays the chord: every accompaniment note belongs to the sounding chord', () => {
    for (const c of MATRIX) {
      for (const a of accompOf(c)) {
        expect(chordAt(c, a.start + 0.001).pcs).toContain(pc(a.pitch));
      }
    }
  });

  it('keeps the bass in a low register', () => {
    for (const c of MATRIX) {
      const lowest = Math.min(...accompOf(c).map((n: NoteEvent) => n.pitch));
      expect(lowest).toBeGreaterThanOrEqual(24);
      expect(lowest).toBeLessThanOrEqual(52);
    }
  });
});
