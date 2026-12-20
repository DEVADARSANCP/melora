/**
 * Harmonisation: choose chords that fit a melody we already have.
 *
 * The speech melody comes first, so the chords must follow it (the opposite
 * of the theme engine). This is a shortest-path (Viterbi) search over one
 * chord per harmonic slot (half bar in 4/4, bar in 3/4), minimising:
 *   - melody fit:   stressed / long / on-the-beat notes should be chord tones
 *   - progression:  changes that appear in the mood's curated progressions
 *                   are free; other functional moves cost a little, backwards
 *                   moves (dominant → subdominant) cost more
 *   - cadences:     a statement's last note sits on I, approached from V;
 *                   questions end on V (open); commas avoid the tonic
 *   - framing:      the intro and the closing bar are the tonic chord
 */
import type { Key } from '../types';
import type { MoodProfile } from '../moods';
import { parseRoman, type Chord } from '../chords';
import type { ChordSpan } from '../engine/harmony';
import { isChordTone } from '../engine/pitch';
import type { PhraseKind } from './prosody';

export interface HarmonyNote {
  start: number;
  duration: number;
  /** Target scale degree. */
  degree: number;
  stressed: boolean;
  /** Set on the last note of a phrase. */
  phraseEnd?: PhraseKind;
}

function functionOf(chord: Chord): 'T' | 'S' | 'D' {
  if (chord.rootDegree === 4 || chord.rootDegree === 6) return 'D';
  if (chord.rootDegree === 1 || chord.rootDegree === 3) return 'S';
  return 'T';
}

export function harmonizeMelody(
  notes: HarmonyNote[],
  key: Key,
  profile: MoodProfile,
  beatsPerBar: number,
  introBars: number,
  totalBars: number,
): ChordSpan[] {
  // Palette and preferred moves come from the mood's curated progressions.
  const sequences = [...profile.progressions.antecedent, ...profile.progressions.consequent, ...profile.progressions.contrast].map(
    (p) => p.flatMap((bar) => bar.split(' ')),
  );
  const symbols = [...new Set(sequences.flat())];
  const palette = symbols.map((s) => parseRoman(s, key));
  const bigrams = new Set(sequences.flatMap((seq) => seq.slice(1).map((s, i) => `${seq[i]}>${s}`)));
  const tonicIdx = Math.max(
    0,
    palette.findIndex((c) => c.rootDegree === 0 && !c.roman.startsWith('b') && !c.roman.startsWith('#')),
  );

  const slotLen = beatsPerBar === 4 ? 2 : beatsPerBar;
  const slotsPerBar = beatsPerBar / slotLen;
  const slotCount = totalBars * slotsPerBar;
  const lastNote = notes[notes.length - 1];

  const emission = (slot: number, c: Chord): number => {
    const s0 = slot * slotLen;
    const s1 = s0 + slotLen;
    let cost = 0;
    if (slot < introBars * slotsPerBar) return c === palette[tonicIdx] ? 0 : 20;
    if (s0 > lastNote.start) return c.rootDegree === 0 && functionOf(c) === 'T' ? 0 : 20; // closing bar

    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      const overlap = Math.min(n.start + n.duration, s1) - Math.max(n.start, s0);
      if (overlap <= 0) continue;
      const startsHere = n.start >= s0 - 1e-6;
      let weight = overlap * (startsHere ? (n.stressed ? 2 : 1) * (Math.abs(n.start - s0) < 1e-6 ? 1.5 : 1) : 0.5);
      if (n.phraseEnd) weight *= 1.5;
      if (!isChordTone(c, n.degree)) cost += weight;

      if (n.phraseEnd && startsHere) {
        if (n.phraseEnd === 'statement' || n.phraseEnd === 'exclamation') {
          if (!(c.rootDegree === 0 && functionOf(c) === 'T') || c.roman.startsWith('b')) cost += 8;
        } else if (n.phraseEnd === 'question' || n.phraseEnd === 'wh-question') {
          if (c.rootDegree !== 4) cost += 8;
        } else if (c.rootDegree === 0) cost += 2;
      }
      // The slot just before a closing note wants the dominant (V → I).
      const next = notes[i + 1];
      if (
        next?.phraseEnd &&
        (next.phraseEnd === 'statement' || next.phraseEnd === 'exclamation') &&
        next.start >= s1 - 1e-6 &&
        next.start < s1 + slotLen
      ) {
        if (c.rootDegree !== 4) cost += 2.5;
      }
    }
    // Colour chords (borrowed, secondary) only when they earn their place.
    if (/^[b#]/.test(c.roman) || /III7|II$/.test(c.roman)) cost += 0.3;
    return cost;
  };

  const transition = (a: Chord, b: Chord, slot: number): number => {
    if (a === b) return slot % slotsPerBar === 0 ? 0.6 : 0.1; // prefer a change per bar, allow holding
    if (bigrams.has(`${a.roman}>${b.roman}`)) return 0;
    const fa = functionOf(a);
    const fb = functionOf(b);
    if (fa === 'D' && fb === 'S') return 1.5;
    if (fa === fb) return 0.8;
    return 0.5;
  };

  // Viterbi
  const cost: number[][] = [];
  const back: number[][] = [];
  for (let s = 0; s < slotCount; s++) {
    cost.push([]);
    back.push([]);
    palette.forEach((c, j) => {
      const e = emission(s, c);
      if (s === 0) {
        cost[s][j] = e;
        back[s][j] = -1;
        return;
      }
      let best = Infinity;
      let arg = 0;
      palette.forEach((p, k) => {
        const v = cost[s - 1][k] + transition(p, c, s);
        if (v < best) {
          best = v;
          arg = k;
        }
      });
      cost[s][j] = best + e;
      back[s][j] = arg;
    });
  }
  const path: number[] = new Array(slotCount);
  let j = cost[slotCount - 1].indexOf(Math.min(...cost[slotCount - 1]));
  for (let s = slotCount - 1; s >= 0; s--) {
    path[s] = j;
    j = back[s][j];
  }

  // Merge equal chords within a bar into one span.
  const spans: ChordSpan[] = [];
  for (let s = 0; s < slotCount; s++) {
    const chord = palette[path[s]];
    const bar = Math.floor(s / slotsPerBar);
    const prev = spans[spans.length - 1];
    if (prev && prev.chord === chord && prev.bar === bar) prev.duration += slotLen;
    else spans.push({ start: s * slotLen, duration: slotLen, bar, chord });
  }
  return spans;
}
