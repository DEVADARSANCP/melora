/**
 * Pitch, scale and key utilities.
 *
 * Melodies are generated in DIATONIC DEGREE space: degree 0 is the tonic near
 * middle C, 1 is the next scale step up, -1 the step below, 7 the tonic an
 * octave up, and so on. Working in degrees (not semitones) is what makes motif
 * transformations musical: a sequence "one step higher" stays in the key.
 */
import type { Key, Mode } from './types';

export const MODE_INTERVALS: Record<Mode, readonly number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10], // natural minor; harmony raises 7̂ where the chord asks for it
};

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/** Keys conventionally written with flats. */
const FLAT_MAJOR = new Set([5, 10, 3, 8, 1]); // F Bb Eb Ab Db
const FLAT_MINOR = new Set([2, 7, 0, 5, 10]); // D G C F Bb

export const pc = (n: number): number => ((n % 12) + 12) % 12;
export const mod7 = (n: number): number => ((n % 7) + 7) % 7;

export function prefersFlats(key: Key): boolean {
  return key.mode === 'major' ? FLAT_MAJOR.has(key.tonic) : FLAT_MINOR.has(key.tonic);
}

export function pitchClassName(pitchClass: number, flats: boolean): string {
  return (flats ? FLAT_NAMES : SHARP_NAMES)[pc(pitchClass)];
}

export function midiToName(midi: number, flats = false): string {
  return `${pitchClassName(midi, flats)}${Math.floor(midi / 12) - 1}`;
}

/**
 * Note name spelled for a key: flats in flat keys, except the raised leading
 * tone in minor keys, which is always a sharp/natural (C♯ in D minor).
 */
export function spellInKey(midi: number, key: Key): string {
  const isLeadingTone = key.mode === 'minor' && pc(midi) === pc(key.tonic - 1);
  return midiToName(midi, prefersFlats(key) && !isLeadingTone);
}

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];

/**
 * Correct spelling from the scale degree: the letter comes from the degree,
 * the accidental from the actual pitch. B♭ over a borrowed iv in D major,
 * C♯ as the leading tone of D minor, B♮ over III7 in E♭ major.
 */
export function spellDegree(midi: number, degree: number, key: Key): string {
  const tonicLetter = LETTERS.indexOf(pitchClassName(key.tonic, prefersFlats(key))[0]);
  const letterIdx = (tonicLetter + mod7(degree)) % 7;
  let diff = pc(midi - LETTER_PC[letterIdx]);
  if (diff > 6) diff -= 12;
  const accidental = diff === 0 ? '' : diff > 0 ? '#'.repeat(diff) : 'b'.repeat(-diff);
  // Octave follows the letter (B#3 sounds as C4, Cb5 as B4).
  const octave = Math.floor((midi - diff) / 12) - 1;
  return `${LETTERS[letterIdx]}${accidental}${octave}`;
}

export function keyName(key: Key): string {
  return `${pitchClassName(key.tonic, prefersFlats(key))} ${key.mode}`;
}

export function scalePitchClasses(key: Key): number[] {
  return MODE_INTERVALS[key.mode].map((i) => pc(key.tonic + i));
}

/** MIDI number of degree 0 (tonic in the octave starting at middle C). */
export function tonicReference(key: Key): number {
  return 60 + key.tonic;
}

/** Plain diatonic degree → MIDI, ignoring any chord alterations. */
export function degreeToMidiPlain(key: Key, degree: number): number {
  const octave = Math.floor(degree / 7);
  return tonicReference(key) + 12 * octave + MODE_INTERVALS[key.mode][mod7(degree)];
}

/** Nearest degree whose plain pitch is at or below / above a MIDI number. */
export function midiToNearestDegree(key: Key, midi: number): number {
  let best = 0;
  let bestDist = Infinity;
  const approx = Math.round(((midi - tonicReference(key)) * 7) / 12);
  for (let d = approx - 3; d <= approx + 3; d++) {
    const dist = Math.abs(degreeToMidiPlain(key, d) - midi);
    if (dist < bestDist) {
      bestDist = dist;
      best = d;
    }
  }
  return best;
}
