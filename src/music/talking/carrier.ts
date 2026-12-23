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
  /** A tune to play over the chords (it carries the words in the talk box); chords then play softer. */
  melody?: TalkNote[];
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
  const melody = opts.melody ?? [];
  // With a melody the chords step back: quieter, a slower ripple, and kept below the tune.
  const soft = melody.length ? 0.72 : 1;
  const top = melody.length ? Math.min(highest, 76) : highest;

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
    for (let p = bass + 13; p <= top; p++) if (chord.pcs.includes(p % 12)) tones.push(p);

    // Full chord on the change, then a rising-and-falling ripple through it.
    for (const p of tones) notes.push({ pitch: p, start: t, duration: end - t, velocity: Math.round(72 * soft), role: 'chord' });
    const upper = tones.slice(2);
    const period = Math.max(1, 2 * upper.length - 2);
    let k = 0;
    const step = melody.length ? 2 / ripple : 1 / ripple;
    for (let s = t + step; s < end - 0.01; s += step, k++) {
      const i = k % period;
      const idx = i < upper.length ? i : period - i;
      notes.push({ pitch: upper[idx], start: s, duration: end - s, velocity: Math.round(64 * soft), role: 'chord' }); // held by the pedal
      // Every beat, refresh the bass and a middle tone so the low end never fades.
      if (k % Math.max(1, Math.round(1 / step / 2)) === 0) {
        notes.push({ pitch: bass + 12, start: s, duration: end - s, velocity: Math.round(58 * soft), role: 'chord' });
        notes.push({ pitch: upper[Math.floor(upper.length / 2)], start: s, duration: end - s, velocity: Math.round(56 * soft), role: 'chord' });
      }
    }
  }
  notes.push(...melody.map((n) => ({ ...n, role: 'melody' as const })));
  return { notes, pedal, chords };
}
