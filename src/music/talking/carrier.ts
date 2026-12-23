/**
 * What the piano plays underneath the words in the talk box.
 *
 * The talk box can only shape sound that is there, so the carrier keeps the
 * piano ringing: a chord progression in the key, spread wide across the
 * keyboard (many partials for the voice to shape), with the pedal down and a
 * steady ripple of re-strikes so no moment goes quiet.
 */
import { parseRoman } from '../chords';
import type { Key } from '../types';
import type { TalkNote } from './analyze';

export interface CarrierOptions {
  key?: Key;
  /** Roman numerals, one per chord. */
  progression?: string[];
  /** Seconds per chord. */
  chordSeconds?: number;
  /** Re-strikes per second (the ripple). */
  ripple?: number;
  lowest?: number;
  highest?: number;
}

export interface CarrierPlan {
  notes: TalkNote[];
  /** Pedal changes, seconds: one per chord. */
  pedal: { start: number; end: number }[];
  chords: { start: number; roman: string; name: string }[];
}

export function planCarrier(seconds: number, opts: CarrierOptions = {}): CarrierPlan {
  const key = opts.key ?? { tonic: 0, mode: 'major' };
  const progression = opts.progression ?? ['I', 'vi', 'IV', 'V'];
  const chordSeconds = opts.chordSeconds ?? 2;
  const ripple = opts.ripple ?? 8;
  const lowest = opts.lowest ?? 40;
  const highest = opts.highest ?? 91;

  const notes: TalkNote[] = [];
  const pedal: CarrierPlan['pedal'] = [];
  const chords: CarrierPlan['chords'] = [];
  const total = seconds + 0.5;

  for (let c = 0, t = 0; t < total; c++, t += chordSeconds) {
    const chord = parseRoman(progression[c % progression.length], key);
    const end = Math.min(t + chordSeconds, total);
    chords.push({ start: t, roman: chord.roman, name: chord.name });
    pedal.push({ start: t + 0.02, end: end - 0.02 });

    // Root in the bass, then every chord tone from the tenor up.
    let bass = lowest;
    while (bass % 12 !== chord.rootPc) bass++;
    const tones = [bass, bass + 12];
    for (let p = bass + 13; p <= highest; p++) if (chord.pcs.includes(p % 12)) tones.push(p);

    // Full chord on the change, then a rising-and-falling ripple through it.
    for (const p of tones) notes.push({ pitch: p, start: t, duration: end - t, velocity: 72 });
    const upper = tones.slice(2);
    const period = Math.max(1, 2 * upper.length - 2);
    let k = 0;
    for (let s = t + 1 / ripple; s < end - 0.01; s += 1 / ripple, k++) {
      const i = k % period;
      const idx = i < upper.length ? i : period - i;
      notes.push({ pitch: upper[idx], start: s, duration: end - s, velocity: 64 }); // held by the pedal
      // Every beat, refresh the bass and a middle tone so the low end never fades.
      if (k % Math.round(ripple / 2) === 0) {
        notes.push({ pitch: bass + 12, start: s, duration: end - s, velocity: 58 });
        notes.push({ pitch: upper[Math.floor(upper.length / 2)], start: s, duration: end - s, velocity: 56 });
      }
    }
  }
  return { notes, pedal, chords };
}
