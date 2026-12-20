/**
 * Motifs: the short musical idea the whole melody is built from.
 *
 * A motif is one bar of rhythm plus a contour written as DIATONIC INTERVALS
 * (+1 = one scale step up, -2 = a third down). Because the contour is in scale
 * steps, the same motif can be restated on any chord and still stay in key.
 *
 * Development techniques used by the melody stage:
 *   repetition    same rhythm and contour
 *   sequence      same contour restarted on a different chord tone
 *   varied ending last interval turned around
 *   fragmentation the motif's head repeated in a rising sequence
 *   inversion     contour upside down (used for the contrasting B motif)
 */
import type { MoodProfile, ContourShape } from '../moods';
import type { Rng } from '../random';
import type { Interpretation } from '../interpret';
import { cellsFor, cellsWithCount, isStrongBeat, onsets, type Density, type RhythmCell } from '../rhythm';

export interface Motif {
  rhythm: number[];
  intervals: number[];
  shape: ContourShape;
}

function contourIntervals(shape: ContourShape, count: number, rng: Rng): number[] {
  const n = Math.max(0, count - 1);
  const step = () => (rng.chance(0.25) ? 2 : 1);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const firstHalf = i < Math.ceil(n / 2);
    switch (shape) {
      case 'arch':
        out.push(firstHalf ? step() : -1);
        break;
      case 'rise':
        out.push(i === n - 1 && n > 2 ? -1 : step());
        break;
      case 'fall':
        out.push(i === 0 ? rng.pick([2, 3, 4]) : -1);
        break;
      case 'valley':
        out.push(firstHalf ? -1 : step());
        break;
      case 'wave':
        out.push(i % 2 === 0 ? step() : -1);
        break;
    }
  }
  return out;
}

/**
 * Choose the motif rhythm from the focus word: one note per syllable plus a
 * landing note, with the stressed syllable on a strong beat or a long note.
 */
function chooseMotifRhythm(
  rng: Rng,
  profile: MoodProfile,
  beatsPerBar: number,
  interp: Interpretation,
): RhythmCell {
  const preferredDensities = profile.melody.density.filter(([, w]) => w >= 1).map(([d]) => d);
  const allowed = new Set(preferredDensities.flatMap((d) => cellsFor(beatsPerBar, d)));
  const target = Math.min(6, Math.max(3, interp.syllables + 1));

  for (const count of [target, target - 1, target + 1, target - 2, 3, 4]) {
    const candidates = cellsWithCount(beatsPerBar, count).filter((c) => allowed.has(c));
    if (!candidates.length) continue;
    const ons = (c: RhythmCell) => onsets(c);
    const scored = candidates.map((c) => {
      const s = Math.min(interp.stress, c.length - 1);
      const stressed = isStrongBeat(ons(c)[s], beatsPerBar) || c[s] === Math.max(...c);
      return { c, score: stressed ? 1 : 0 };
    });
    const best = Math.max(...scored.map((s) => s.score));
    return rng.pick(scored.filter((s) => s.score === best).map((s) => s.c));
  }
  return rng.pick(cellsFor(beatsPerBar, 'mid'));
}

export function createMotif(
  rng: Rng,
  profile: MoodProfile,
  beatsPerBar: number,
  interp: Interpretation,
): Motif {
  const rhythm = [...chooseMotifRhythm(rng, profile, beatsPerBar, interp)];
  const shape = rng.pick(profile.melody.contours);
  const intervals = contourIntervals(shape, rhythm.length, rng);
  // An opening leap (a 4th or 5th) gives the motif a recognisable gesture;
  // the melody stage always recovers from it by step.
  if (shape !== 'fall' && intervals.length >= 2 && rng.chance(profile.melody.leapiness)) {
    intervals[0] = rng.pick(profile.melody.openingLeaps ?? [3, 4]);
    intervals[1] = -1;
  }
  return { rhythm, intervals, shape };
}

/** The contrasting B idea: inverted contour on a rhythm of a different density. */
export function deriveContrastMotif(a: Motif, rng: Rng, beatsPerBar: number): Motif {
  const densities: Density[] = a.rhythm.length >= 5 ? ['low', 'mid'] : ['mid', 'high'];
  const pool = densities.flatMap((d) => cellsFor(beatsPerBar, d)).filter((c) => c.length !== a.rhythm.length);
  const rhythm = [...rng.pick(pool.length ? pool : cellsFor(beatsPerBar, 'mid'))];
  const inverted = a.intervals.map((i) => -i);
  // Extend by continuing the inverted line's last direction stepwise, rather
  // than cycling (cycling a leap + step produces a see-saw).
  const lastDir = Math.sign(inverted[inverted.length - 1] ?? 1) || 1;
  const intervals = Array.from({ length: rhythm.length - 1 }, (_, i) => inverted[i] ?? lastDir);
  return { rhythm, intervals, shape: a.shape };
}

/**
 * Fragmentation: repeat the motif's head, each repetition one step higher
 * (a rising sequence that drives toward the phrase's climax).
 */
/** Highest and lowest point of an interval sequence, relative to its first note. */
export function contourExtent(intervals: number[]): { peak: number; low: number } {
  let pos = 0;
  let peak = 0;
  let low = 0;
  for (const i of intervals) {
    pos += i;
    peak = Math.max(peak, pos);
    low = Math.min(low, pos);
  }
  return { peak, low };
}

export function fragmentIntervals(motif: Motif, noteCount: number, sequenceStep = 1): number[] {
  const head = motif.intervals.slice(0, Math.min(motif.intervals.length, Math.max(2, Math.ceil(motif.intervals.length / 2))));
  if (head.length === 0) head.push(1);
  const headSpan = head.reduce((a, b) => a + b, 0);
  // Interval that restarts the head one sequence step higher. A zero here would
  // just repeat the previous note, so drift upward instead.
  let connect = sequenceStep - headSpan;
  if (connect === 0) connect = sequenceStep;
  const out: number[] = [];
  while (out.length < noteCount - 1) {
    for (const h of head) {
      if (out.length >= noteCount - 1) break;
      out.push(h);
    }
    if (out.length < noteCount - 1) out.push(connect);
  }
  return out;
}
