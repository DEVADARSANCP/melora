/**
 * Rhythmic vocabulary: one-bar cells, written as note durations in beats.
 *
 * Cells are hand-picked idiomatic figures rather than random subdivisions:
 * each one has a clear pulse, lands on beat 1 and sums exactly to one bar.
 */
import type { Rng } from './random';

export type Density = 'low' | 'mid' | 'high';
export type RhythmCell = readonly number[];

const CELLS: Record<number, Record<Density, RhythmCell[]>> = {
  4: {
    low: [
      [2, 2],
      [3, 1],
      [1.5, 0.5, 2],
      [2, 1, 1],
      [1, 1, 2],
    ],
    mid: [
      [1, 1, 1, 1],
      [1.5, 0.5, 1, 1],
      [1, 0.5, 0.5, 2],
      [0.5, 0.5, 1, 2],
      [1, 1, 1.5, 0.5],
      [1.5, 0.5, 2],
      [2, 0.5, 0.5, 1],
    ],
    high: [
      [0.5, 0.5, 0.5, 0.5, 1, 1],
      [1, 0.5, 0.5, 1, 1],
      [0.75, 0.25, 0.5, 0.5, 1, 1],
      [0.5, 0.5, 1, 0.5, 0.5, 1],
      [1, 0.5, 0.5, 0.5, 0.5, 1],
    ],
  },
  3: {
    low: [
      [2, 1],
      [1, 2],
      [1.5, 0.5, 1],
    ],
    mid: [
      [1, 1, 1],
      [1.5, 0.5, 1],
      [1, 0.5, 0.5, 1],
      [2, 0.5, 0.5],
    ],
    high: [
      [0.5, 0.5, 1, 1],
      [1, 0.5, 0.5, 0.5, 0.5],
      [0.5, 0.5, 0.5, 0.5, 1],
      [0.75, 0.25, 1, 1],
    ],
  },
};

export function cellsFor(beatsPerBar: number, density: Density): RhythmCell[] {
  const table = CELLS[beatsPerBar];
  if (!table) throw new Error(`Unsupported meter ${beatsPerBar}/4`);
  return table[density];
}

/** All cells with exactly `count` notes, across densities. */
export function cellsWithCount(beatsPerBar: number, count: number): RhythmCell[] {
  const table = CELLS[beatsPerBar];
  return [...table.low, ...table.mid, ...table.high].filter((c) => c.length === count);
}

export function onsets(cell: RhythmCell): number[] {
  const result: number[] = [];
  let t = 0;
  for (const d of cell) {
    result.push(t);
    t += d;
  }
  return result;
}

/** Strong beats: the downbeat, plus beat 3 in 4/4. */
export function isStrongBeat(positionInBar: number, beatsPerBar: number): boolean {
  if (Math.abs(positionInBar) < 1e-6) return true;
  return beatsPerBar === 4 && Math.abs(positionInBar - 2) < 1e-6;
}

/**
 * Light rhythmic variation of a cell that keeps it recognisable:
 * split one long note in two, or merge two short notes.
 */
export function varyCell(cell: RhythmCell, rng: Rng): number[] {
  const out = [...cell];
  const longIdx = out.findIndex((d, i) => d >= 2 && i > 0);
  if (longIdx >= 0 && rng.chance(0.6)) {
    const d = out[longIdx];
    out.splice(longIdx, 1, d - 1, 1);
    return out;
  }
  const shortPair = out.findIndex((d, i) => i > 0 && i < out.length - 1 && d === 0.5 && out[i + 1] === 0.5);
  if (shortPair >= 0) {
    out.splice(shortPair, 2, 1);
    return out;
  }
  // Dotted figure: 1 + 1 → 1.5 + 0.5 on a later pair.
  const evenPair = out.findIndex((d, i) => i > 0 && i < out.length - 1 && d === 1 && out[i + 1] === 1);
  if (evenPair >= 0) out.splice(evenPair, 2, 1.5, 0.5);
  return out;
}
