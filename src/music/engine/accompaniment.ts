/**
 * Accompaniment: the left hand.
 *
 * For each chord: a bass note (the root, kept close to the previous bass), plus
 * a close-position voicing chosen to move as little as possible from the
 * previous chord (voice leading) and to stay below the melody. A texture
 * pattern then turns bass + voicing into notes.
 */
import type { PedalEvent } from '../types';
import type { AccompanimentPattern, MoodProfile } from '../moods';
import type { Rng } from '../random';
import { pc } from '../scales';
import type { FormPlan } from './form';
import type { ChordSpan } from './harmony';
import type { MelodyNote } from './melody';

export interface AccompNote {
  pitch: number;
  start: number;
  duration: number;
  /** Added to the base accompaniment velocity. */
  velocityOffset: number;
  bass: boolean;
}

const BASS_RANGE: [number, number] = [36, 50];
const VOICING_RANGE: [number, number] = [48, 67];

function chooseBass(rootPc: number, prev: number): number {
  let best = 43;
  let bestScore = Infinity;
  for (let p = BASS_RANGE[0]; p <= BASS_RANGE[1]; p++) {
    if (pc(p) !== rootPc) continue;
    const score = Math.abs(p - prev) + 0.3 * Math.abs(p - 43);
    if (score < bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best;
}

/** All close-position voicings of the chord inside the voicing range. */
function closeVoicings(pcs: number[], floor: number): number[][] {
  const result: number[][] = [];
  const unique = [...new Set(pcs)];
  for (let bottom = Math.max(VOICING_RANGE[0], floor); bottom < Math.max(VOICING_RANGE[0], floor) + 12; bottom++) {
    if (!unique.includes(pc(bottom))) continue;
    const voicing = [bottom];
    for (const p of unique) {
      if (p === pc(bottom)) continue;
      let note = bottom + 1;
      while (pc(note) !== p) note++;
      voicing.push(note);
    }
    voicing.sort((a, b) => a - b);
    if (voicing[voicing.length - 1] <= VOICING_RANGE[1]) result.push(voicing);
  }
  return result;
}

function chooseVoicing(pcs: number[], prev: number[] | null, bass: number, melodyFloor: number): number[] {
  let candidates = closeVoicings(pcs, bass + 3);
  if (!candidates.length) candidates = closeVoicings(pcs, VOICING_RANGE[0]);
  let best = candidates[0];
  let bestScore = Infinity;
  for (const v of candidates) {
    const top = v[v.length - 1];
    let score = 0;
    if (top >= melodyFloor) score += 50; // never cross above the melody
    if (prev) {
      const centroid = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
      score += Math.abs(centroid(v) - centroid(prev)) * 2;
      // Common tones held in place are rewarded.
      score -= v.filter((n) => prev.includes(n)).length * 1.5;
    }
    score += Math.abs(v[0] - 55) * 0.2;
    if (score < bestScore) {
      bestScore = score;
      best = v;
    }
  }
  return best;
}

/** Zig-zag over the upper tones: 1,2,3,2,1,2,3,… (index 0 is the bass). */
function arpeggioIndex(k: number, toneCount: number): number {
  if (k === 0) return 0;
  const upper = toneCount - 1;
  if (upper <= 1) return 1;
  const period = 2 * (upper - 1);
  const pos = (k - 1) % period;
  return 1 + (pos < upper ? pos : period - pos);
}

function renderPattern(
  pattern: AccompanimentPattern | 'final',
  span: ChordSpan,
  bass: number,
  voicing: number[],
): AccompNote[] {
  const notes: AccompNote[] = [];
  const { start, duration } = span;
  const add = (pitch: number, offset: number, dur: number, velocityOffset: number, isBass = false) =>
    notes.push({ pitch, start: start + offset, duration: dur, velocityOffset, bass: isBass });

  switch (pattern) {
    case 'arpeggio': {
      const tones = [bass, ...voicing];
      const count = Math.round(duration / 0.5);
      for (let k = 0; k < count; k++) {
        const idx = arpeggioIndex(k, tones.length);
        if (idx === 0) add(bass, k * 0.5, k === 0 ? duration : 0.48, 6, true);
        else add(tones[idx], k * 0.5, 0.48, k % 2 === 0 ? -2 : -6);
      }
      break;
    }
    case 'alberti': {
      add(bass, 0, duration, 4, true);
      const [low, mid, high] = voicing;
      const figure = [low, high ?? mid, mid, high ?? mid];
      const count = Math.round(duration / 0.5);
      for (let k = 0; k < count; k++) add(figure[k % 4], k * 0.5, 0.45, k % 2 === 0 ? -4 : -8);
      break;
    }
    case 'block': {
      add(bass, 0, duration * 0.98, 4, true);
      const first = duration >= 4 ? 2 : duration;
      voicing.forEach((p) => add(p, 0, first * 0.97, -2));
      if (duration >= 4) voicing.forEach((p) => add(p, 2, 1.95, -10));
      break;
    }
    case 'pulse': {
      add(bass, 0, Math.min(duration, 2) * 0.95, 6, true);
      if (duration >= 4) add(bass, 2, 1.9, 2, true);
      for (let beat = 0; beat < duration; beat++) {
        voicing.forEach((p) => add(p, beat, 0.6, beat === 0 ? -2 : -9));
      }
      break;
    }
    case 'waltz': {
      add(bass, 0, Math.min(duration, 1) * 0.95, 6, true);
      if (duration === 1) voicing.forEach((p) => add(p, 0, 0.8, -6));
      for (let beat = 1; beat < duration; beat++) voicing.forEach((p) => add(p, beat, 0.8, -9));
      break;
    }
    case 'sweep': {
      // Wide broken chord: root, fifth, octave, then the chord tones above,
      // rising in eighths and turning back — an open, orchestral spread.
      const chordPcs = new Set(voicing.map(pc));
      const fifth = bass + 7;
      const spread = [bass, ...(chordPcs.has(pc(fifth)) ? [fifth] : []), bass + 12];
      const top = voicing.filter((p) => p > bass + 12);
      const tones = [...spread, ...(top.length ? top : voicing.map((p) => p + 12).filter((p) => p > bass + 12).slice(0, 2))];
      const count = Math.round(duration / 0.5);
      for (let k = 0; k < count; k++) {
        const idx = arpeggioIndex(k, tones.length);
        if (idx === 0) add(bass, k * 0.5, k === 0 ? duration : 0.48, 6, true);
        else add(tones[idx], k * 0.5, 0.48, k % 2 === 0 ? -1 : -6);
      }
      break;
    }
    case 'anthem': {
      // Octave bass held under full chords struck on the strong beats.
      add(bass, 0, duration * 0.98, 8, true);
      if (bass - 12 >= 28) add(bass - 12, 0, duration * 0.98, 4, true);
      const hits = duration >= 4 ? [0, 2, 3] : duration === 3 ? [0, 1, 2] : [0];
      hits.forEach((beat, i) => {
        const next = hits[i + 1] ?? duration;
        if (beat >= duration) return;
        voicing.forEach((p) => add(p, beat, (next - beat) * 0.95, beat === 0 ? 0 : -7));
      });
      break;
    }
    case 'final': {
      add(bass, 0, duration, 6, true);
      if (bass - 12 >= 28) add(bass - 12, 0, duration, 2, true);
      voicing.forEach((p, i) => add(p, 0.07 * (i + 1), duration - 0.07 * (i + 1), -4));
      break;
    }
  }
  return notes;
}

const PEDALLED = new Set<AccompanimentPattern | 'final'>(['arpeggio', 'waltz', 'block', 'sweep', 'anthem', 'final']);

export function composeAccompaniment(
  spans: ChordSpan[],
  form: FormPlan,
  profile: MoodProfile,
  beatsPerBar: number,
  melody: MelodyNote[],
  rng: Rng,
): { notes: AccompNote[]; pedal: PedalEvent[] } {
  const pool = beatsPerBar === 3 ? profile.accompaniment.patterns3 : profile.accompaniment.patterns4;
  const patternA = rng.pick(pool);
  const others = pool.filter((p) => p !== patternA);
  const patternB = others.length ? rng.pick(others) : patternA;
  const lastBar = form.totalBars - 1;

  const sectionOfBar = (bar: number) => form.phrases.find((p) => bar >= p.startBar && bar < p.startBar + p.bars);

  const notes: AccompNote[] = [];
  const pedal: PedalEvent[] = [];
  let prevBass = 43;
  let prevVoicing: number[] | null = null;

  for (const span of spans) {
    const phrase = sectionOfBar(span.bar);
    const climactic = profile.accompaniment.climax && phrase && phrase.intensity >= 0.7;
    const pattern: AccompanimentPattern | 'final' =
      span.bar === lastBar
        ? 'final'
        : climactic
          ? profile.accompaniment.climax!
          : phrase?.motif === 'B'
            ? patternB
            : patternA;

    const overlapping = melody.filter((m) => m.start < span.start + span.duration && m.start + m.duration > span.start);
    const melodyFloor = overlapping.length ? Math.min(...overlapping.map((m) => m.pitch)) : 72;

    const bass = chooseBass(span.chord.rootPc, prevBass);
    const voicing = chooseVoicing(span.chord.pcs, prevVoicing, bass, melodyFloor);
    notes.push(...renderPattern(pattern, span, bass, voicing));

    if (PEDALLED.has(pattern)) {
      const end = span.bar === lastBar ? span.start + span.duration : span.start + span.duration - 0.05;
      pedal.push({ start: span.start + 0.05, end });
    }
    prevBass = bass;
    prevVoicing = voicing;
  }
  return { notes, pedal };
}
