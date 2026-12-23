/**
 * A melody that follows the words.
 *
 * From the voice we find the syllables (voiced stretches, split at dips in
 * loudness) and how high each one is spoken (its pitch, by the YIN method).
 * Each syllable becomes one piano note, starting where the syllable starts and
 * following the voice's rise and fall, but written in the key: long notes land
 * on a tone of the chord that is sounding, short ones on any scale tone. In the
 * talk box that melody is what pronounces the words, so tune and speech line up.
 */
import { parseRoman } from '../chords';
import { MODE_INTERVALS } from '../scales';
import type { Key } from '../types';
import type { TalkNote } from './analyze';

export interface VoiceFrame {
  time: number;
  /** Hz, or null where the voice is unvoiced or silent. */
  f0: number | null;
  db: number;
}

export interface SpokenSyllable {
  start: number;
  end: number;
  /** Median pitch, Hz. */
  f0: number;
  peakDb: number;
}

const HOP = 0.01;

/** Pitch and loudness every 10 ms (YIN on a signal decimated to ~11 kHz). */
export function trackVoice(samples: Float32Array, sampleRate: number): VoiceFrame[] {
  const factor = Math.max(1, Math.round(sampleRate / 11025));
  const rate = sampleRate / factor;
  const x = new Float32Array(Math.floor(samples.length / factor));
  for (let i = 0; i < x.length; i++) {
    let s = 0;
    for (let j = 0; j < factor; j++) s += samples[i * factor + j];
    x[i] = s / factor;
  }
  const win = Math.round(0.04 * rate);
  const minLag = Math.floor(rate / 420);
  const maxLag = Math.ceil(rate / 70);
  const hop = Math.round(HOP * rate);
  const d = new Float64Array(maxLag + 1);
  const frames: VoiceFrame[] = [];

  for (let start = 0; start + win + maxLag < x.length; start += hop) {
    let energy = 0;
    for (let i = 0; i < win; i++) energy += x[start + i] * x[start + i];
    const db = 10 * Math.log10(energy / win + 1e-12);

    // Cumulative mean normalised difference function.
    let running = 0;
    let lag: number | null = null;
    for (let tau = 1; tau <= maxLag; tau++) {
      let sum = 0;
      for (let i = 0; i < win; i++) {
        const diff = x[start + i] - x[start + i + tau];
        sum += diff * diff;
      }
      running += sum;
      d[tau] = running > 0 ? (sum * tau) / running : 1;
    }
    for (let tau = minLag; tau < maxLag; tau++) {
      if (d[tau] < 0.15) {
        while (tau + 1 < maxLag && d[tau + 1] < d[tau]) tau++;
        lag = tau;
        break;
      }
    }
    if (lag === null) {
      let best = minLag;
      for (let tau = minLag; tau <= maxLag; tau++) if (d[tau] < d[best]) best = tau;
      if (d[best] < 0.3) lag = best;
    }
    // Parabolic interpolation for a finer lag.
    let f0: number | null = null;
    if (lag !== null && lag > 1 && lag < maxLag) {
      const a = d[lag - 1];
      const b = d[lag];
      const c = d[lag + 1];
      const shift = (a - c) / (2 * (a - 2 * b + c) || 1);
      f0 = rate / (lag + Math.max(-0.5, Math.min(0.5, shift)));
    }
    frames.push({ time: (start + win / 2) / rate, f0, db });
  }
  return frames;
}

/**
 * Voiced stretches of speech, split into syllables at dips in loudness.
 * With `expected` (the syllable count of the known text), the segments are
 * fitted to exactly that many: the longest are split at their quietest point,
 * or the closest neighbours merged.
 */
export function findSyllables(frames: VoiceFrame[], expected?: number): SpokenSyllable[] {
  if (!frames.length) return [];
  const loudest = Math.max(...frames.map((f) => f.db));
  const voiced = frames.map((f) => f.f0 !== null && f.db > loudest - 32);
  // Smoothed loudness for finding dips between syllables.
  const smooth = frames.map((_, i) => {
    let s = 0;
    let n = 0;
    for (let j = Math.max(0, i - 2); j <= Math.min(frames.length - 1, i + 2); j++, n++) s += frames[j].db;
    return s / n;
  });

  const runs: [number, number][] = [];
  for (let i = 0; i < frames.length; ) {
    if (!voiced[i]) {
      i++;
      continue;
    }
    let j = i;
    // Bridge gaps of up to 30 ms inside a voiced stretch.
    while (j + 1 < frames.length && (voiced[j + 1] || (voiced[j + 2] ?? false) || (voiced[j + 3] ?? false))) j++;
    if (j - i >= 4) runs.push([i, j]);
    i = j + 1;
  }

  const segments: [number, number][] = []; // frame index ranges [a, b)
  const minLen = 8; // 80 ms
  for (const [a, b] of runs) {
    // Split at loudness valleys at least 4 dB below the peaks either side.
    const cuts = [a];
    let k = a + minLen;
    while (k < b - minLen) {
      const isMin = smooth[k] <= smooth[k - 1] && smooth[k] <= smooth[k + 1];
      if (isMin) {
        const left = Math.max(...smooth.slice(cuts[cuts.length - 1], k));
        const right = Math.max(...smooth.slice(k, Math.min(b, k + 25)));
        if (left - smooth[k] >= 4 && right - smooth[k] >= 4) {
          cuts.push(k);
          k += minLen;
          continue;
        }
      }
      k++;
    }
    cuts.push(b + 1);
    for (let c = 0; c + 1 < cuts.length; c++) segments.push([cuts[c], cuts[c + 1]]);
  }

  if (expected && expected > 0 && segments.length) {
    // Too few: split the longest segment at its quietest frame near the middle.
    while (segments.length < expected) {
      let longest = 0;
      for (let i = 1; i < segments.length; i++) {
        if (segments[i][1] - segments[i][0] > segments[longest][1] - segments[longest][0]) longest = i;
      }
      const [a, b] = segments[longest];
      if (b - a < 6) break; // nothing left that can be split
      let cut = Math.floor((a + b) / 2);
      for (let k = Math.floor(a + (b - a) * 0.3); k <= Math.ceil(a + (b - a) * 0.7); k++) if (smooth[k] < smooth[cut]) cut = k;
      segments.splice(longest, 1, [a, cut], [cut, b]);
    }
    // Too many: merge the pair separated by the smallest gap.
    while (segments.length > expected) {
      let best = 0;
      for (let i = 1; i + 1 < segments.length; i++) {
        if (segments[i + 1][0] - segments[i][1] < segments[best + 1][0] - segments[best][1]) best = i;
      }
      segments.splice(best, 2, [segments[best][0], segments[best + 1][1]]);
    }
  }

  const syllables: SpokenSyllable[] = [];
  let lastF0 = 200;
  for (const [a, b] of segments) {
    const span = frames.slice(a, b);
    const pitches = span.map((f) => f.f0).filter((f): f is number => f !== null).sort((p, q) => p - q);
    const f0 = pitches.length ? pitches[Math.floor(pitches.length / 2)] : lastF0;
    lastF0 = f0;
    syllables.push({
      start: span[0].time - HOP / 2,
      end: span[span.length - 1].time + HOP / 2,
      f0,
      peakDb: Math.max(...span.map((f) => f.db)),
    });
  }
  return syllables;
}

export interface VoiceMelodyOptions {
  key?: Key;
  progression?: string[];
  chordSeconds?: number;
  /** MIDI pitch the melody centres on (the speaker's average pitch maps here). */
  center?: number;
  /** How strongly the melody exaggerates the voice's rise and fall. */
  expressiveness?: number;
  range?: [number, number];
  /** The words' syllables, in order (from the known text): fits the note count and labels each note. */
  lyrics?: string[];
}

/** One melody note per spoken syllable, in the key and on the chords. */
export function voiceMelody(samples: Float32Array, sampleRate: number, opts: VoiceMelodyOptions = {}): TalkNote[] {
  const key = opts.key ?? { tonic: 0, mode: 'major' };
  const progression = opts.progression ?? ['I', 'vi', 'IV', 'V'];
  const chordSeconds = opts.chordSeconds ?? 2;
  const [lo, hi] = opts.range ?? [57, 84];
  const expressiveness = opts.expressiveness ?? 1.4;
  const syllables = findSyllables(trackVoice(samples, sampleRate), opts.lyrics?.length);
  if (!syllables.length) return [];

  const scale = MODE_INTERVALS[key.mode].map((i) => (i + key.tonic) % 12);
  let center = opts.center ?? 67;
  while (!scale.includes(((center % 12) + 12) % 12)) center++;

  const logs = syllables.map((s) => Math.log2(s.f0)).sort((a, b) => a - b);
  const median = logs[Math.floor(logs.length / 2)];
  const loudest = Math.max(...syllables.map((s) => s.peakDb));

  const nearest = (target: number, pcs: number[], prev: number | null) => {
    let best = center;
    let bestScore = Infinity;
    for (let p = lo; p <= hi; p++) {
      if (!pcs.includes(p % 12)) continue;
      const leap = prev === null ? 0 : Math.abs(p - prev);
      const score = Math.abs(p - target) + (leap > 7 ? (leap - 7) * 1.5 : 0) + (leap === 6 ? 1 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best;
  };

  const notes: TalkNote[] = [];
  let prev: number | null = null;
  syllables.forEach((s, i) => {
    const chord = parseRoman(progression[Math.floor(s.start / chordSeconds) % progression.length], key);
    const target = center + 12 * (Math.log2(s.f0) - median) * expressiveness;
    const long = s.end - s.start >= 0.16;
    const pitch = nearest(target, long ? chord.pcs : scale, prev);
    const next = syllables[i + 1];
    const end = next && next.start - s.end < 0.45 ? next.start : s.end + 0.2;
    const level = Math.max(0, Math.min(1, (s.peakDb - (loudest - 30)) / 30));
    notes.push({
      pitch,
      start: Math.max(0, s.start - 0.015),
      duration: Math.max(0.12, end - s.start),
      velocity: Math.round(74 + 34 * level),
      role: 'melody',
      lyric: opts.lyrics && opts.lyrics.length === syllables.length ? opts.lyrics[i] : undefined,
    });
    prev = pitch;
  });
  return notes;
}
