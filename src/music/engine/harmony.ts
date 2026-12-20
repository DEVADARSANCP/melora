/**
 * Harmony: turns the form's Roman-numeral progressions into timed chords.
 */
import type { Key } from '../types';
import { parseRoman, type Chord } from '../chords';
import type { FormPlan } from './form';

export interface ChordSpan {
  start: number;
  duration: number;
  bar: number;
  chord: Chord;
}

/** How several chords share one bar. Longer values go first (stronger beat). */
export function splitBar(count: number, beatsPerBar: number): number[] {
  if (count === 1) return [beatsPerBar];
  if (count === 2) return beatsPerBar === 4 ? [2, 2] : [2, 1];
  if (count === 3) return beatsPerBar === 4 ? [2, 1, 1] : [1, 1, 1];
  return Array.from({ length: count }, () => beatsPerBar / count);
}

export function buildHarmony(form: FormPlan, key: Key, beatsPerBar: number): ChordSpan[] {
  const spans: ChordSpan[] = [];
  const firstChord = form.phrases[0].progression[0].split(' ')[0];
  for (let bar = 0; bar < form.introBars; bar++) {
    spans.push({ start: bar * beatsPerBar, duration: beatsPerBar, bar, chord: parseRoman(firstChord, key) });
  }
  for (const phrase of form.phrases) {
    phrase.progression.forEach((barSymbols, i) => {
      const bar = phrase.startBar + i;
      const symbols = barSymbols.split(' ');
      const durations = splitBar(symbols.length, beatsPerBar);
      let t = bar * beatsPerBar;
      symbols.forEach((symbol, j) => {
        spans.push({ start: t, duration: durations[j], bar, chord: parseRoman(symbol, key) });
        t += durations[j];
      });
    });
  }
  return spans;
}

/** Returns a lookup that finds the chord sounding at any beat. */
export function chordLookup(spans: ChordSpan[]): (beat: number) => Chord {
  return (beat: number) => {
    for (let i = spans.length - 1; i >= 0; i--) {
      if (beat >= spans[i].start - 1e-6) return spans[i].chord;
    }
    return spans[0].chord;
  };
}
