/**
 * Degree ↔ pitch realisation with chord awareness.
 */
import type { Key } from '../types';
import type { Chord, ChordTone } from '../chords';
import { degreeToMidiPlain, mod7, pc } from '../scales';

export function chordToneForDegree(chord: Chord, degree: number): ChordTone | undefined {
  return chord.tones.find((t) => t.degree === mod7(degree));
}

/**
 * MIDI pitch of a diatonic degree sounding over a chord. If the chord spells
 * that degree differently from the key (G♯ over E major in A minor, A♭ over a
 * borrowed iv in C major), the chord's spelling wins.
 */
export function degreeToMidi(key: Key, degree: number, chord?: Chord): number {
  const plain = degreeToMidiPlain(key, degree);
  if (!chord) return plain;
  const tone = chordToneForDegree(chord, degree);
  if (!tone) return plain;
  let diff = pc(tone.pitchClass - plain);
  if (diff > 6) diff -= 12;
  return plain + diff;
}

export function isChordTone(chord: Chord, degree: number): boolean {
  return chordToneForDegree(chord, degree) !== undefined;
}

/** Stable chord tone: root, 3rd, 5th or sus tone (not 7th/9th). */
export function isStableTone(chord: Chord, degree: number): boolean {
  const tone = chordToneForDegree(chord, degree);
  return tone !== undefined && tone.role !== 'seventh' && tone.role !== 'ninth';
}

/** Degree congruent to `targetMod` (0–6) nearest to `near`, optionally excluding `near` itself. */
export function nearestDegreeWithMod(targetMod: number, near: number, excludeSame = false): number {
  let best = near;
  let bestDist = Infinity;
  for (let d = near - 6; d <= near + 6; d++) {
    if (mod7(d) !== mod7(targetMod)) continue;
    if (excludeSame && d === near) continue;
    const dist = Math.abs(d - near);
    if (dist < bestDist || (dist === bestDist && d < best)) {
      best = d;
      bestDist = dist;
    }
  }
  return best;
}
